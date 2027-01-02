from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from documents.models import MedicalDocument
from family_care.services import build_emergency_profile
from health_trends.models import TimelineEvent

from .models import (
    Appointment,
    ChildGrowthProfile,
    InsurancePolicy,
    PartnerConnection,
    SecondOpinionRequest,
    VaccinationRecord,
    WearableDailySummary,
)


User = get_user_model()


class FutureModulesApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="future-user",
            email="future@example.com",
            password="test-password-123",
        )
        self.other = User.objects.create_user(
            username="other-future",
            email="other@example.com",
            password="test-password-123",
        )
        self.admin = User.objects.create_user(
            username="future-admin",
            email="future-admin@example.com",
            password="test-password-123",
            is_staff=True,
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_strategy_requires_admin_and_includes_roadmap_rules(self):
        denied = self.client.get("/api/v1/future-modules/strategy/")
        self.assertEqual(denied.status_code, 403)

        admin_token = Token.objects.create(user=self.admin)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {admin_token.key}")
        response = self.client.get("/api/v1/future-modules/strategy/")

        self.assertEqual(response.status_code, 200)
        self.assertIn("roadmap", response.data)
        self.assertIn("data_extension_strategy", response.data)
        self.assertIn("advanced_ai_safety", response.data)
        self.assertGreaterEqual(len(response.data["roadmap"]), 15)

    def test_vaccination_record_adds_reminder_logic_and_timeline(self):
        tomorrow = (timezone.localdate() + timedelta(days=5)).isoformat()
        response = self.client.post(
            "/api/v1/future-modules/vaccinations/",
            {
                "vaccine_name": "Influenza",
                "dose_label": "Annual",
                "next_due_on": tomorrow,
                "provider": "Family clinic",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["reminder_rules"])
        vac_id = response.data["id"]
        self.assertEqual(VaccinationRecord.objects.filter(owner=self.user).count(), 1)
        self.assertTrue(
            TimelineEvent.objects.filter(
                owner=self.user,
                event_type=TimelineEvent.EventType.VACCINATION,
                source_id=vac_id,
            ).exists()
        )

        # Mark completed updates status and preserves record
        done = self.client.post(
            f"/api/v1/future-modules/vaccinations/{vac_id}/mark-completed/",
            {},
            format="json",
        )
        self.assertEqual(done.status_code, 200)
        self.assertEqual(done.data["status"], VaccinationRecord.Status.COMPLETED)

        # Delete cleans up timeline event
        deleted = self.client.delete(f"/api/v1/future-modules/vaccinations/{vac_id}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(
            TimelineEvent.objects.filter(owner=self.user, source_type="vaccination_record", source_id=vac_id).exists()
        )

    def test_foreign_document_link_rejected(self):
        other_doc = MedicalDocument.objects.create(
            owner=self.other,
            title="Foreign cert",
            document_type=MedicalDocument.DocumentType.VACCINATION_CERTIFICATE,
            file="fake/path.pdf",
            original_filename="cert.pdf",
            content_type="application/pdf",
            size_bytes=128,
        )
        response = self.client.post(
            "/api/v1/future-modules/vaccinations/",
            {"vaccine_name": "Tetanus", "document_id": other_doc.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_second_opinion_request_uses_guardrails_fallback(self):
        response = self.client.post(
            "/api/v1/future-modules/second-opinions/",
            {
                "concern": "I want to understand if my report and prescription need another doctor review.",
                "related_document_ids": [],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], SecondOpinionRequest.Status.READY_FOR_DOCTOR)
        self.assertIn("discussion_points", response.data)
        self.assertTrue(response.data["safety_language"])
        self.assertEqual(response.data["model_name"], "gemini-3.1-flash-lite")
        self.assertTrue(
            TimelineEvent.objects.filter(owner=self.user, event_type=TimelineEvent.EventType.SECOND_OPINION).exists()
        )

    def test_second_opinion_uses_gemini_when_configured(self):
        mock_response = MagicMock()
        mock_response.parsed = None
        mock_response.text = (
            '{"summary_title":"Thyroid Follow-up Review",'
            '"discussion_points":["Review TSH trend"],'
            '"questions_to_ask":["Should TSH be repeated in 6 weeks?"],'
            '"relevant_findings":["User asked for second opinion"],'
            '"missing_tests_to_discuss":["Ask about free T4"]}'
        )
        with patch.dict("os.environ", {"GEMINI_SAFETY_REVIEW_API_KEY": "fake-key"}):
            with patch("future_modules.services.genai.Client") as mock_client:
                mock_client.return_value.models.generate_content.return_value = mock_response
                response = self.client.post(
                    "/api/v1/future-modules/second-opinions/",
                    {"concern": "Should I get a second opinion on my thyroid lab?"},
                    format="json",
                )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.data["ai_generated"])
        self.assertEqual(response.data["summary_title"], "Thyroid Follow-up Review")

    def test_future_records_are_owner_scoped(self):
        VaccinationRecord.objects.create(owner=self.other, vaccine_name="Other vaccine")
        other_pol = InsurancePolicy.objects.create(
            owner=self.other,
            provider_name="Private Insurer",
            policy_number="PRIV-1",
        )
        self.assertEqual(self.client.get("/api/v1/future-modules/vaccinations/").data, [])
        self.assertEqual(self.client.get(f"/api/v1/future-modules/insurance/{other_pol.id}/").status_code, 404)

    def test_emergency_profile_only_includes_opted_in_insurance_and_doctor(self):
        InsurancePolicy.objects.create(
            owner=self.user,
            provider_name="Hidden Insurer",
            policy_number="HIDE-1",
            share_in_emergency=False,
        )
        InsurancePolicy.objects.create(
            owner=self.user,
            provider_name="Emergency Insurer",
            policy_number="EMER-99",
            emergency_claim_phone="+91-1800-999",
            share_in_emergency=True,
        )
        Appointment.objects.create(
            owner=self.user,
            title="Cardiology visit",
            doctor_name="Dr. Meera Rao",
            specialty="Cardiology",
            doctor_phone="+91-9876500000",
            appointment_at=timezone.now() + timedelta(days=3),
            share_in_emergency=True,
        )
        Appointment.objects.create(
            owner=self.user,
            title="Private visit",
            doctor_name="Dr. Secret",
            appointment_at=timezone.now() + timedelta(days=4),
            share_in_emergency=False,
        )

        payload = build_emergency_profile(self.user)
        self.assertEqual(len(payload["insurance"]), 1)
        self.assertEqual(payload["insurance"][0]["provider_name"], "Emergency Insurer")
        self.assertEqual(len(payload["doctor_contacts"]), 1)
        self.assertEqual(payload["doctor_contacts"][0]["doctor_name"], "Dr. Meera Rao")

    def test_child_profile_and_measurements_crud_and_vaccine_link(self):
        child = self.client.post(
            "/api/v1/future-modules/children/",
            {"child_name": "Aarav", "date_of_birth": "2022-04-10"},
            format="json",
        )
        self.assertEqual(child.status_code, 201)
        child_id = child.data["id"]

        meas = self.client.post(
            f"/api/v1/future-modules/children/{child_id}/measurements/",
            {"measured_on": "2026-12-01", "height_cm": "102.50", "weight_kg": "16.40"},
            format="json",
        )
        self.assertEqual(meas.status_code, 201)
        self.assertTrue(
            TimelineEvent.objects.filter(owner=self.user, event_type=TimelineEvent.EventType.CHILD_GROWTH).exists()
        )

        vac = self.client.post(
            "/api/v1/future-modules/vaccinations/",
            {"vaccine_name": "MMR Booster", "child": child_id},
            format="json",
        )
        self.assertEqual(vac.status_code, 201)
        self.assertEqual(vac.data["child_name"], "Aarav")

        # Delete measurement
        del_m = self.client.delete(
            f"/api/v1/future-modules/children/{child_id}/measurements/{meas.data['id']}/"
        )
        self.assertEqual(del_m.status_code, 204)
        self.assertEqual(ChildGrowthProfile.objects.filter(owner=self.user).count(), 1)

    def test_wearable_csv_import_and_averages(self):
        csv_text = (
            "date,steps,sleep_hours,resting_heart_rate,spo2_percent,weight_kg,active_minutes\n"
            f"{timezone.localdate().isoformat()},8500,7.5,64,98.2,71.4,45\n"
            f"{(timezone.localdate() - timedelta(days=1)).isoformat()},6500,6.5,66,97.8,71.6,30\n"
        )
        res = self.client.post(
            "/api/v1/future-modules/wearables/summaries/import-csv/",
            {"csv_text": csv_text},
            format="json",
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["imported"], 2)
        self.assertEqual(WearableDailySummary.objects.filter(owner=self.user).count(), 2)

        strategy = self.client.get("/api/v1/future-modules/wearables/strategy/")
        self.assertEqual(strategy.status_code, 200)
        self.assertEqual(strategy.data["weekly_averages"]["avg_steps"], 7500)

    def test_education_library_personalization_and_state(self):
        res = self.client.get("/api/v1/future-modules/education-library/")
        self.assertEqual(res.status_code, 200)
        self.assertGreaterEqual(len(res.data), 10)
        item_id = res.data[0]["id"]

        state = self.client.post(
            f"/api/v1/future-modules/education-library/{item_id}/state/",
            {"is_saved": True, "is_read": True},
            format="json",
        )
        self.assertEqual(state.status_code, 200)
        self.assertTrue(state.data["is_saved"])
        self.assertTrue(state.data["is_read"])

    def test_partner_connection_blocked_for_common_user_and_preventive_overview_works(self):
        denied = self.client.post(
            "/api/v1/future-modules/partner-connections/",
            {
                "partner_type": "pharmacy",
                "provider_name": "MedPlus Local",
                "consent_scopes": ["active_prescription", "allergy_warnings"],
            },
            format="json",
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(PartnerConnection.objects.filter(owner=self.user).count(), 0)

        prev = self.client.get("/api/v1/future-modules/preventive-overview/")
        self.assertEqual(prev.status_code, 200)
        self.assertIn("checklist", prev.data)
        self.assertIn("counts", prev.data)
        self.assertNotIn("partner_connections", prev.data["counts"])

        self.assertEqual(self.client.get("/api/v1/future-modules/status/").status_code, 403)

        admin_token = Token.objects.create(user=self.admin)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {admin_token.key}")
        status_res = self.client.get("/api/v1/future-modules/status/")
        self.assertEqual(status_res.status_code, 200)
        self.assertGreaterEqual(len(status_res.data["modules"]), 15)

    def test_integration_boundaries_require_admin_and_document_partner_consent(self):
        self.assertEqual(self.client.get("/api/v1/future-modules/integration-boundaries/").status_code, 403)

        admin_token = Token.objects.create(user=self.admin)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {admin_token.key}")
        response = self.client.get("/api/v1/future-modules/integration-boundaries/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 4)
        self.assertTrue(all(item["consent_required"] for item in response.data))

    def test_ensure_education_deduplicates_duplicate_titles(self):
        from .models import HealthEducationContent
        from .services import EDUCATION_BLUEPRINT, ensure_health_education_content

        sample = EDUCATION_BLUEPRINT[0]
        HealthEducationContent.objects.create(**sample)
        HealthEducationContent.objects.create(**sample)

        records = ensure_health_education_content()
        self.assertEqual(len(records), len(EDUCATION_BLUEPRINT))
        self.assertEqual(
            HealthEducationContent.objects.filter(title=sample["title"]).count(),
            1,
        )
        prev = self.client.get("/api/v1/future-modules/preventive-overview/")
        self.assertEqual(prev.status_code, 200)
        self.assertIn("recommended_education", prev.data)
