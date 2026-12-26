from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from ai_services.gemini_client import GeminiServiceError
from documents.models import MedicalDocument
from health_profiles.models import Allergy, HealthProfile
from health_trends.models import TimelineEvent

from .models import Medication, MedicationWarning, PrescriptionAnalysis
from .services import (
    ExtractedInteractionSchema,
    ExtractedMedicationSchema,
    ExtractedScheduleSchema,
    PrescriptionExtractionSchema,
)


User = get_user_model()


def _sample_prescription_extraction() -> PrescriptionExtractionSchema:
    return PrescriptionExtractionSchema(
        prescribed_by="Dr. Rohan Deshmukh",
        prescription_date="2026-12-18",
        summary="This prescription treats an acute upper respiratory infection over 5 days.",
        doctor_questions=[
            "Should I avoid starting Amoxil given my recorded allergy?",
            "How many days should I continue Cetirizine if symptoms clear early?",
        ],
        safety_review_notes=["Confirm penicillin allergy before starting Amoxil."],
        medications=[
            ExtractedMedicationSchema(
                brand_name="Amoxil",
                active_ingredient="Amoxicillin",
                strength="500 mg",
                route="oral",
                purpose="Antibiotic for bacterial infections.",
                usage_guidance="Take at evenly spaced times.",
                side_effects=["Nausea", "Rash"],
                food_warnings=["Can be taken with food."],
                alcohol_warning="Avoid alcohol if it worsens stomach upset.",
                driving_warning="Avoid driving if dizzy.",
                schedule=ExtractedScheduleSchema(
                    dosage="1 capsule",
                    frequency="Twice daily for 5 days",
                    duration="5 days",
                    food_relation="with_food",
                    timing=["morning", "night"],
                    instructions="Complete the prescribed course unless advised otherwise.",
                    missed_dose_note="Take when remembered; never double the next dose.",
                ),
            ),
            ExtractedMedicationSchema(
                brand_name="Crocin",
                active_ingredient="Paracetamol",
                strength="650 mg",
                route="oral",
                purpose="Fever and mild pain relief.",
                usage_guidance="Do not exceed daily dose.",
                side_effects=["Nausea"],
                food_warnings=["Avoid duplicate paracetamol cold products."],
                alcohol_warning="Avoid alcohol due to liver risk.",
                driving_warning="Usually non-drowsy.",
                schedule=ExtractedScheduleSchema(
                    dosage="1 tablet",
                    frequency="As needed (max 3/day)",
                    duration="3 days",
                    food_relation="after_food",
                    timing=["as_needed"],
                    instructions="Take after food.",
                ),
            ),
        ],
        interactions=[
            ExtractedInteractionSchema(
                severity="info",
                title="No major interaction expected",
                message="Amoxicillin and paracetamol do not typically interact significantly.",
            )
        ],
    )


class PrescriptionAnalysisApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="rx-user",
            email="rx@example.com",
            password="test-password-123",
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.document = MedicalDocument.objects.create(
            owner=self.user,
            title="Clinic prescription",
            document_type=MedicalDocument.DocumentType.PRESCRIPTION,
            file="medical_documents/user_1/prescription.pdf",
            original_filename="prescription.pdf",
            content_type="application/pdf",
            size_bytes=10,
            source_date=date(2026, 7, 1),
            analysis_handoff={"ready_for": "prescription_analysis", "status": "pending"},
        )

    @patch("medication_intelligence.services.generate_structured")
    def test_create_prescription_analysis_extracts_medications_and_timeline(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")

        response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], PrescriptionAnalysis.ProcessingStatus.COMPLETED)
        self.assertEqual(response.data["model_name"], "gemini-3.1-flash-lite")
        self.assertEqual(response.data["prescribed_by"], "Dr. Rohan Deshmukh")
        self.assertEqual(response.data["analysis_payload"]["source"], "gemini_live")
        self.assertIn("morning", response.data["analysis_payload"]["daily_schedule"])
        self.assertEqual(len(response.data["analysis_payload"]["daily_schedule"]["morning"]), 1)
        self.assertEqual(len(response.data["analysis_payload"]["daily_schedule"]["as_needed"]), 1)
        self.assertTrue(response.data["analysis_payload"]["doctor_questions"])
        # Benign "Usually non-drowsy" driving note for Crocin should NOT spam top warning list
        self.assertFalse(
            MedicationWarning.objects.filter(
                analysis__owner=self.user,
                medication__brand_name="Crocin",
                warning_type=MedicationWarning.WarningType.DRIVING,
            ).exists()
        )
        self.assertEqual(len(response.data["medications"]), 2)
        self.assertTrue(response.data["medications"][0]["schedules"])
        self.assertEqual(
            response.data["medications"][0]["schedules"][0]["notification_plan"]["food_relation_label"],
            "With food",
        )
        self.assertEqual(
            response.data["medications"][0]["schedules"][0]["notification_plan"]["duration"],
            "5 days",
        )
        self.assertGreaterEqual(len(response.data["medication_warnings"]), 1)

        analysis = PrescriptionAnalysis.objects.get(owner=self.user)
        self.assertEqual(analysis.medications.count(), 2)
        self.assertTrue(
            TimelineEvent.objects.filter(
                owner=self.user,
                event_type=TimelineEvent.EventType.PRESCRIPTION,
                source_id=analysis.id,
            ).exists()
        )
        self.document.refresh_from_db()
        self.assertEqual(self.document.status, MedicalDocument.ProcessingStatus.ANALYZED)
        self.assertEqual(
            self.document.analysis_handoff["latest_prescription_analysis_id"],
            analysis.id,
        )

    @patch("medication_intelligence.services.generate_structured")
    def test_gemini_failure_marks_analysis_and_document_failed(self, mock_generate):
        mock_generate.side_effect = GeminiServiceError("Invalid API key")

        response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("Invalid API key", response.data["detail"])
        analysis = PrescriptionAnalysis.objects.get(owner=self.user)
        self.assertEqual(analysis.status, PrescriptionAnalysis.ProcessingStatus.FAILED)
        self.document.refresh_from_db()
        self.assertEqual(self.document.status, MedicalDocument.ProcessingStatus.FAILED)

    def test_rejects_non_prescription_document(self):
        report = MedicalDocument.objects.create(
            owner=self.user,
            title="Blood report",
            document_type=MedicalDocument.DocumentType.LAB_REPORT,
            file="medical_documents/user_1/report.pdf",
            original_filename="report.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )

        response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": report.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    @patch("medication_intelligence.services.generate_structured")
    def test_allergy_match_creates_critical_warning(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")

        profile = HealthProfile.objects.create(user=self.user, privacy_consent=True)
        Allergy.objects.create(
            profile=profile,
            name="Amoxicillin",
            reaction="Rash",
            severity="high",
        )

        response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["safety_review_required"])
        self.assertTrue(
            MedicationWarning.objects.filter(
                analysis__owner=self.user,
                warning_type=MedicationWarning.WarningType.ALLERGY,
                severity=MedicationWarning.Severity.CRITICAL,
            ).exists()
        )

    @patch("medication_intelligence.services.generate_structured")
    def test_penicillin_allergy_matches_amoxicillin(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")

        profile = HealthProfile.objects.create(user=self.user, privacy_consent=True)
        Allergy.objects.create(profile=profile, name="Penicillin", reaction="Hives", severity="high")

        response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            MedicationWarning.objects.filter(
                analysis__owner=self.user,
                warning_type=MedicationWarning.WarningType.ALLERGY,
                severity=MedicationWarning.Severity.CRITICAL,
            ).exists()
        )

    def test_medication_list_is_owner_scoped(self):
        other = User.objects.create_user(username="other-rx", password="test-password-123")
        other_document = MedicalDocument.objects.create(
            owner=other,
            title="Other prescription",
            document_type=MedicalDocument.DocumentType.PRESCRIPTION,
            file="medical_documents/user_2/prescription.pdf",
            original_filename="prescription.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )
        other_analysis = PrescriptionAnalysis.objects.create(
            owner=other,
            document=other_document,
            status=PrescriptionAnalysis.ProcessingStatus.COMPLETED,
            model_name="gemini-3.1-flash-lite",
        )
        Medication.objects.create(
            owner=other,
            analysis=other_analysis,
            brand_name="Other med",
            active_ingredient="Other",
        )

        response = self.client.get("/api/v1/prescriptions/medications/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    @patch("medication_intelligence.services.generate_structured")
    def test_status_endpoint_returns_summary(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")

        create_response = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )
        analysis_id = create_response.data["id"]

        response = self.client.get(f"/api/v1/prescriptions/analyses/{analysis_id}/status/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], PrescriptionAnalysis.ProcessingStatus.COMPLETED)
        self.assertEqual(response.data["medication_count"], 2)

    @patch("medication_intelligence.services.generate_structured")
    def test_expired_rx_marked_ongoing_emits_mismatch_flag(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")
        self.document.source_date = date(2026, 1, 1)
        self.document.save(update_fields=["source_date"])

        created = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )
        analysis_id = created.data["id"]

        response = self.client.post(
            f"/api/v1/prescriptions/analyses/{analysis_id}/lifecycle/",
            {"status": "ongoing_renewed", "reason": "Doctor renewed"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["is_expired"])
        self.assertIn("taking_expired_rx", response.data["mismatch_flags"])

    @patch("medication_intelligence.services.generate_structured")
    def test_individual_medication_status_update(self, mock_generate):
        mock_generate.return_value = (_sample_prescription_extraction(), "gemini-3.1-flash-lite")

        created = self.client.post(
            "/api/v1/prescriptions/analyses/",
            {"document_id": self.document.id},
            format="json",
        )
        med_id = created.data["medications"][0]["id"]

        response = self.client.post(
            f"/api/v1/prescriptions/medications/{med_id}/status/",
            {"status": "stopped", "reason": "Mild side effect"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["user_status"], "stopped")
        self.assertEqual(response.data["user_reason"], "Mild side effect")
