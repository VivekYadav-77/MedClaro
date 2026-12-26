from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from ai_services.gemini_client import GeminiServiceError
from documents.models import MedicalDocument

from .models import BiomarkerResult, ReportAnalysis
from .services import (
    BiomarkerExplanationsSchema,
    ExtractedBiomarkerSchema,
    ReportExtractionSchema,
)


User = get_user_model()


def _sample_extraction() -> ReportExtractionSchema:
    return ReportExtractionSchema(
        overall_summary="Your blood count looks healthy, while LDL cholesterol and HbA1c are mildly elevated and worth discussing with your doctor.",
        priority_actions=[
            "Share your LDL (154 mg/dL) and HbA1c (6.1%) with your clinician at your next visit.",
            "Focus on high-fiber vegetarian meals like oats, dal, and vegetables.",
            "Ask whether a repeat lipid and HbA1c panel in 3 months is recommended.",
        ],
        key_findings=[
            "LDL cholesterol is above the usual target range.",
            "HbA1c is in the prediabetic range.",
        ],
        food_guidance=["Increase soluble fiber from oats, beans, and vegetables."],
        lifestyle_guidance=["Aim for 30 minutes of brisk walking most days."],
        doctor_prompts=["Should I repeat LDL and HbA1c in 3 months?"],
        safety_review_notes=["Flagged elevated lipid and glycemic markers for follow-up."],
        biomarkers=[
            ExtractedBiomarkerSchema(
                name="Hemoglobin",
                code="HGB",
                value="13.8",
                unit="g/dL",
                normal_range="13.0-17.0",
                status="normal",
                severity=0,
                summary="Within normal adult male range.",
                explanations=BiomarkerExplanationsSchema(
                    explain_to_grandma="Your blood oxygen carrier looks steady.",
                    simple="Hemoglobin is 13.8 g/dL, which is normal.",
                    detailed="Within expected laboratory limits.",
                    medical_student="Normal HGB excludes overt anemia.",
                    doctor_mode="HGB 13.8 g/dL (ref 13.0-17.0), normal.",
                ),
                recommendations=["Maintain balanced nutrition."],
            ),
            ExtractedBiomarkerSchema(
                name="LDL Cholesterol",
                code="LDL",
                value="154",
                unit="mg/dL",
                normal_range="<100",
                status="high",
                severity=2,
                summary="Elevated above standard LDL target.",
                explanations=BiomarkerExplanationsSchema(
                    explain_to_grandma="This fatty substance is a bit higher than ideal.",
                    simple="LDL is 154 mg/dL, above <100 mg/dL.",
                    detailed="Elevated LDL is worth discussing with a clinician.",
                    medical_student="Assess ASCVD risk and lifestyle/statin indications.",
                    doctor_mode="LDL 154 mg/dL (ref <100), high, severity 2.",
                ),
                recommendations=["Review diet and repeat lipid panel."],
            ),
            ExtractedBiomarkerSchema(
                name="HbA1c",
                code="A1C",
                value="6.1",
                unit="%",
                normal_range="<5.7",
                status="high",
                severity=1,
                summary="Mildly elevated into the prediabetic range.",
                explanations=BiomarkerExplanationsSchema(
                    explain_to_grandma="Your 3-month sugar average is slightly high.",
                    simple="HbA1c is 6.1%, above <5.7%.",
                    detailed="Reflects mildly elevated average blood glucose.",
                    medical_student="Prediabetes range (5.7-6.4%); confirm with repeat test.",
                    doctor_mode="HbA1c 6.1% (ref <5.7), high, severity 1.",
                ),
                recommendations=["Discuss glucose monitoring with your doctor."],
            ),
        ],
    )


class ReportAnalysisApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="analysis-user",
            email="analysis@example.com",
            password="test-password-123",
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.document = MedicalDocument.objects.create(
            owner=self.user,
            title="Blood report",
            document_type=MedicalDocument.DocumentType.LAB_REPORT,
            file="medical_documents/user_1/blood-report.pdf",
            original_filename="blood-report.pdf",
            content_type="application/pdf",
            size_bytes=10,
            analysis_handoff={"ready_for": "report_analysis", "status": "pending"},
        )

    @patch("report_analysis.services.generate_structured")
    def test_create_analysis_generates_structured_biomarkers(self, mock_generate):
        mock_generate.return_value = (_sample_extraction(), "gemini-3.1-flash-lite")

        response = self.client.post(
            "/api/v1/report-analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], ReportAnalysis.ProcessingStatus.COMPLETED)
        self.assertEqual(response.data["health_status"], ReportAnalysis.HealthStatus.NEEDS_ATTENTION)
        self.assertEqual(response.data["model_name"], "gemini-3.1-flash-lite")
        self.assertEqual(response.data["analysis_payload"]["source"], "gemini_live")
        self.assertTrue(response.data["analysis_payload"]["overall_summary"])
        self.assertEqual(len(response.data["analysis_payload"]["priority_actions"]), 3)
        self.assertEqual(response.data["analysis_payload"]["status_counts"]["high"], 2)
        self.assertEqual(response.data["analysis_payload"]["status_counts"]["normal"], 1)
        self.assertEqual(len(response.data["biomarkers"]), 3)
        # Abnormal / highest-severity marker should sort first
        self.assertEqual(response.data["biomarkers"][0]["name"], "LDL Cholesterol")
        self.assertEqual(response.data["biomarkers"][-1]["name"], "Hemoglobin")
        self.assertTrue(response.data["safety_review_required"])
        self.assertIn("doctor_mode", response.data["biomarkers"][0]["explanations"])

        analysis = ReportAnalysis.objects.get(owner=self.user)
        self.assertEqual(analysis.biomarkers.count(), 3)
        self.document.refresh_from_db()
        self.assertEqual(self.document.status, MedicalDocument.ProcessingStatus.ANALYZED)
        self.assertEqual(
            self.document.analysis_handoff["latest_report_analysis_id"],
            analysis.id,
        )

    @patch("report_analysis.services.generate_structured")
    def test_gemini_failure_marks_analysis_and_document_failed(self, mock_generate):
        mock_generate.side_effect = GeminiServiceError("Gemini API timeout")

        response = self.client.post(
            "/api/v1/report-analyses/",
            {"document_id": self.document.id},
            format="json",
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("Gemini API timeout", response.data["detail"])
        analysis = ReportAnalysis.objects.get(owner=self.user)
        self.assertEqual(analysis.status, ReportAnalysis.ProcessingStatus.FAILED)
        self.assertIn("Gemini API timeout", analysis.failure_reason)
        self.document.refresh_from_db()
        self.assertEqual(self.document.status, MedicalDocument.ProcessingStatus.FAILED)

    def test_rejects_non_lab_report_document(self):
        prescription = MedicalDocument.objects.create(
            owner=self.user,
            title="Prescription",
            document_type=MedicalDocument.DocumentType.PRESCRIPTION,
            file="medical_documents/user_1/prescription.pdf",
            original_filename="prescription.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )

        response = self.client.post(
            "/api/v1/report-analyses/",
            {"document_id": prescription.id},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_analysis_list_is_owner_scoped(self):
        other = User.objects.create_user(username="other-analysis", password="test-password-123")
        other_document = MedicalDocument.objects.create(
            owner=other,
            title="Other report",
            document_type=MedicalDocument.DocumentType.LAB_REPORT,
            file="medical_documents/user_2/other.pdf",
            original_filename="other.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )
        other_analysis = ReportAnalysis.objects.create(
            owner=other,
            document=other_document,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
            model_name="gemini-3.1-flash-lite",
        )
        BiomarkerResult.objects.create(
            analysis=other_analysis,
            name="Hemoglobin",
            value="13",
            unit="g/dL",
        )

        response = self.client.get("/api/v1/report-analyses/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    @patch("report_analysis.services.generate_structured")
    def test_status_endpoint_returns_analysis_summary(self, mock_generate):
        mock_generate.return_value = (_sample_extraction(), "gemini-3.1-flash-lite")

        create_response = self.client.post(
            "/api/v1/report-analyses/",
            {"document_id": self.document.id},
            format="json",
        )
        analysis_id = create_response.data["id"]

        response = self.client.get(f"/api/v1/report-analyses/{analysis_id}/status/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], ReportAnalysis.ProcessingStatus.COMPLETED)
        self.assertIn("health_score", response.data)

    @patch("report_analysis.services.generate_structured")
    def test_report_lifecycle_override_preserves_original_facts(self, mock_generate):
        mock_generate.return_value = (_sample_extraction(), "gemini-3.1-flash-lite")

        created = self.client.post(
            "/api/v1/report-analyses/",
            {"document_id": self.document.id},
            format="json",
        )
        analysis_id = created.data["id"]

        response = self.client.post(
            f"/api/v1/report-analyses/{analysis_id}/lifecycle/",
            {"status": "superseded", "reason": "Have newer lab report"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["effective_status"], "superseded")
        self.assertEqual(response.data["user_lifecycle"]["reason"], "Have newer lab report")
        self.assertEqual(response.data["system_freshness"], "current")
        self.assertEqual(len(response.data["biomarkers"]), 3)
