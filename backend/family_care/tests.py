from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from daily_health.models import SymptomLog
from documents.models import MedicalDocument
from health_profiles.models import Allergy, EmergencyContact, HealthProfile, KnownCondition
from medication_intelligence.models import Medication, PrescriptionAnalysis
from report_analysis.models import ReportAnalysis

from .models import (
    EmergencyProfileShare,
    FamilyAccessAudit,
    FamilyCircle,
    FamilyInvitation,
    FamilyMembership,
    PermissionGrant,
)


User = get_user_model()


class FamilyCareApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="family-user",
            email="family@example.com",
            password="test-password-123",
        )
        token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        profile = HealthProfile.objects.create(
            user=self.user,
            age=42,
            gender=HealthProfile.Gender.FEMALE,
            blood_group=HealthProfile.BloodGroup.O_POSITIVE,
            location="Delhi",
            privacy_consent=True,
        )
        Allergy.objects.create(profile=profile, name="Penicillin", severity="high")
        KnownCondition.objects.create(profile=profile, name="Hypertension", status="managed")
        EmergencyContact.objects.create(
            profile=profile,
            name="Asha",
            relation="Sister",
            phone="+911234567890",
            is_primary=True,
        )
        report_document = MedicalDocument.objects.create(
            owner=self.user,
            title="Blood report",
            document_type=MedicalDocument.DocumentType.LAB_REPORT,
            file="medical_documents/user_1/report.pdf",
            original_filename="report.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )
        ReportAnalysis.objects.create(
            owner=self.user,
            document=report_document,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
            health_score=76,
            health_status=ReportAnalysis.HealthStatus.NEEDS_ATTENTION,
            key_findings=["LDL needs follow-up"],
            model_name="gemini-3.1-flash-lite",
        )
        prescription_document = MedicalDocument.objects.create(
            owner=self.user,
            title="Prescription",
            document_type=MedicalDocument.DocumentType.PRESCRIPTION,
            file="medical_documents/user_1/rx.pdf",
            original_filename="rx.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )
        prescription = PrescriptionAnalysis.objects.create(
            owner=self.user,
            document=prescription_document,
            status=PrescriptionAnalysis.ProcessingStatus.COMPLETED,
            model_name="gemini-3.1-flash-lite",
        )
        Medication.objects.create(
            owner=self.user,
            analysis=prescription,
            brand_name="Amlodipine",
            active_ingredient="Amlodipine",
            strength="5 mg",
        )
        SymptomLog.objects.create(
            owner=self.user,
            symptom="Headache",
            severity=SymptomLog.Severity.MODERATE,
            started_at=timezone.now(),
        )

    def test_create_circle_adds_owner_membership_permissions_and_audit(self):
        response = self.client.post(
            "/api/v1/family-care/circles/",
            {"name": "My Care Circle", "description": "Trusted people"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        circle = FamilyCircle.objects.get(owner=self.user)
        self.assertEqual(circle.memberships.count(), 1)
        owner_membership = circle.memberships.get(role=FamilyMembership.Role.OWNER)
        self.assertEqual(owner_membership.status, FamilyMembership.Status.ACTIVE)
        self.assertTrue(
            owner_membership.permission_grants.filter(
                permission=PermissionGrant.Permission.DOCTOR_SUMMARY,
                is_allowed=True,
            ).exists()
        )
        self.assertTrue(FamilyAccessAudit.objects.filter(circle=circle, action="circle_created").exists())

    def test_invite_and_revoke_member(self):
        circle = FamilyCircle.objects.create(owner=self.user, name="Care Circle")

        invite_response = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Dr Rao",
                "email": "doctor@example.com",
                "role": FamilyMembership.Role.DOCTOR,
            },
            format="json",
        )

        self.assertEqual(invite_response.status_code, 201)
        membership = FamilyMembership.objects.get(circle=circle, role=FamilyMembership.Role.DOCTOR)
        self.assertTrue(
            membership.permission_grants.filter(
                permission=PermissionGrant.Permission.REPORTS,
                is_allowed=True,
            ).exists()
        )

        revoke_response = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{membership.id}/revoke/",
            format="json",
        )

        self.assertEqual(revoke_response.status_code, 204)
        membership.refresh_from_db()
        self.assertEqual(membership.status, FamilyMembership.Status.REVOKED)
        self.assertFalse(membership.permission_grants.filter(is_allowed=True).exists())

    def test_doctor_summary_contains_clinical_sections(self):
        response = self.client.post("/api/v1/family-care/doctor-summaries/", {}, format="json")

        self.assertEqual(response.status_code, 201)
        payload = response.data["summary_payload"]
        self.assertIn("patient_identity", payload)
        self.assertIn("known_conditions", payload)
        self.assertIn("allergies", payload)
        self.assertIn("current_medicines", payload)
        self.assertIn("recent_reports", payload)
        self.assertIn("symptoms", payload)
        self.assertEqual(response.data["model_name"], "gemini-3.1-flash-lite")

    def test_emergency_share_public_access_and_revoke(self):
        create_response = self.client.post(
            "/api/v1/family-care/emergency-shares/",
            {"expires_in_hours": 24},
            format="json",
        )

        self.assertEqual(create_response.status_code, 201)
        token = create_response.data["token"]
        public_response = self.client.get(
            f"/api/v1/family-care/emergency-shares/{token}/public/"
        )

        self.assertEqual(public_response.status_code, 200)
        self.assertEqual(public_response.data["blood_group"], HealthProfile.BloodGroup.O_POSITIVE)
        self.assertIn("allergies", public_response.data)

        revoke_response = self.client.post(
            f"/api/v1/family-care/emergency-shares/{token}/revoke/",
            format="json",
        )
        self.assertEqual(revoke_response.status_code, 200)
        blocked_response = self.client.get(
            f"/api/v1/family-care/emergency-shares/{token}/public/"
        )
        self.assertEqual(blocked_response.status_code, 404)

    def test_expired_emergency_share_returns_410(self):
        share = EmergencyProfileShare.objects.create(
            owner=self.user,
            profile_payload={"blood_group": "O+"},
            expires_at=timezone.now() - timedelta(hours=1),
        )

        response = self.client.get(
            f"/api/v1/family-care/emergency-shares/{share.token}/public/"
        )

        self.assertEqual(response.status_code, 410)

    def test_family_circles_are_owner_scoped(self):
        other = User.objects.create_user(username="other-family", password="test-password-123")
        FamilyCircle.objects.create(owner=other, name="Other circle")

        response = self.client.get("/api/v1/family-care/circles/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def _create_second_user_client(self, username="relative-user", email="relative@example.com"):
        from rest_framework.test import APIClient

        user = User.objects.create_user(
            username=username,
            email=email,
            password="test-password-123",
        )
        token = Token.objects.create(user=user)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        return user, client

    def test_invite_pending_preview_accept_and_shared_overview_gating(self):
        relative, rel_client = self._create_second_user_client()
        circle = FamilyCircle.objects.create(owner=self.user, name="Parents Circle")

        invite_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Priya",
                "email": relative.email,
                "role": FamilyMembership.Role.CHILD,
            },
            format="json",
        )
        self.assertEqual(invite_res.status_code, 201)
        invite_token = invite_res.data["token"]
        self.assertEqual(invite_res.data["invite_path"], f"/family?invite={invite_token}")

        # Pending discovery by email
        pending_res = rel_client.get("/api/v1/family-care/invitations/pending/")
        self.assertEqual(pending_res.status_code, 200)
        self.assertEqual(len(pending_res.data), 1)
        self.assertEqual(pending_res.data[0]["token"], invite_token)

        # Preview by token
        preview_res = rel_client.get(f"/api/v1/family-care/invitations/{invite_token}/preview/")
        self.assertEqual(preview_res.status_code, 200)
        self.assertEqual(preview_res.data["circle_name"], "Parents Circle")
        self.assertIn("profile", preview_res.data["allowed_permissions"])

        # Accept invite
        accept_res = rel_client.post(f"/api/v1/family-care/invitations/{invite_token}/accept/")
        self.assertEqual(accept_res.status_code, 200)
        membership_id = accept_res.data["membership_id"]

        # Shared With Me list
        shared_res = rel_client.get("/api/v1/family-care/shared-with-me/")
        self.assertEqual(shared_res.status_code, 200)
        self.assertEqual(len(shared_res.data), 1)
        self.assertEqual(shared_res.data[0]["membership_id"], membership_id)

        # Overview strictly permission-gated (CHILD defaults: profile + emergency_profile only)
        overview_res = rel_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(overview_res.status_code, 200)
        self.assertIsNotNone(overview_res.data["profile"])
        self.assertIsNotNone(overview_res.data["emergency_profile"])
        self.assertIsNone(overview_res.data["reports"])
        self.assertIsNone(overview_res.data["medications"])
        self.assertIsNone(overview_res.data["journal"])
        self.assertTrue(
            FamilyAccessAudit.objects.filter(circle=circle, action="viewed_shared_profile").exists()
        )

        # Owner enables REPORTS live -> overview now includes reports
        toggle_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{membership_id}/permissions/",
            {"permission": PermissionGrant.Permission.REPORTS, "is_allowed": True},
            format="json",
        )
        self.assertEqual(toggle_res.status_code, 200)
        self.assertTrue(toggle_res.data["is_allowed"])
        self.assertTrue(
            FamilyAccessAudit.objects.filter(circle=circle, action="permission_updated").exists()
        )

        overview_after = rel_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(overview_after.status_code, 200)
        self.assertIsNotNone(overview_after.data["reports"])
        self.assertIsNone(overview_after.data["medications"])

        # Stranger cannot access overview
        _, stranger_client = self._create_second_user_client("stranger", "stranger@example.com")
        stranger_res = stranger_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(stranger_res.status_code, 403)

        # Revoked member loses access immediately
        self.client.post(f"/api/v1/family-care/circles/{circle.id}/members/{membership_id}/revoke/")
        revoked_res = rel_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(revoked_res.status_code, 403)

    def test_decline_and_expired_invitation(self):
        relative, rel_client = self._create_second_user_client("decliner", "decliner@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Test Circle")

        invite_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {"display_name": "Decliner", "email": relative.email, "role": FamilyMembership.Role.CAREGIVER},
            format="json",
        )
        tok = invite_res.data["token"]
        decline_res = rel_client.post(f"/api/v1/family-care/invitations/{tok}/decline/")
        self.assertEqual(decline_res.status_code, 200)

        invitation = FamilyInvitation.objects.get(token=tok)
        self.assertEqual(invitation.status, FamilyInvitation.Status.REVOKED)

        # Expired invitation cannot be accepted
        exp_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {"display_name": "Late", "email": "late@example.com", "role": FamilyMembership.Role.CHILD},
            format="json",
        )
        exp_tok = exp_res.data["token"]
        FamilyInvitation.objects.filter(token=exp_tok).update(expires_at=timezone.now() - timedelta(hours=2))
        accept_exp = rel_client.post(f"/api/v1/family-care/invitations/{exp_tok}/accept/")
        self.assertEqual(accept_exp.status_code, 400)

    def test_doctor_summary_enriched_fields_with_fallback(self):
        from unittest.mock import patch

        with patch("family_care.services._call_gemini_doctor_summary", return_value=None):
            response = self.client.post("/api/v1/family-care/doctor-summaries/", {}, format="json")

        self.assertEqual(response.status_code, 201)
        payload = response.data["summary_payload"]
        self.assertIn("narrative", payload)
        self.assertIn("executive_brief", payload["narrative"])
        self.assertIn("active_medicines", payload)
        self.assertIn("past_medicines", payload)
        self.assertIn("weekly_progress", payload)
        self.assertIn("mismatch_flags", payload)
        self.assertTrue(len(response.data["questions_for_doctor"]) >= 1)

    def test_emergency_preview_and_public_path(self):
        before_count = EmergencyProfileShare.objects.count()
        preview_res = self.client.get("/api/v1/family-care/emergency-shares/preview/")
        self.assertEqual(preview_res.status_code, 200)
        self.assertEqual(preview_res.data["blood_group"], HealthProfile.BloodGroup.O_POSITIVE)
        self.assertEqual(EmergencyProfileShare.objects.count(), before_count)

        create_res = self.client.post(
            "/api/v1/family-care/emergency-shares/",
            {"expires_in_hours": 24, "label": "Wallet Card"},
            format="json",
        )
        self.assertEqual(create_res.status_code, 201)
        token = create_res.data["token"]
        self.assertEqual(create_res.data["label"], "Wallet Card")
        self.assertEqual(create_res.data["qr_payload"]["public_path"], f"/emergency/{token}")

    def test_caregiver_with_medications_permission_lists_shared_with_me_without_crash(self):
        from medication_intelligence.models import MedicationWarning

        rx_doc = MedicalDocument.objects.create(
            owner=self.user,
            title="Active Rx",
            document_type=MedicalDocument.DocumentType.PRESCRIPTION,
            file="medical_documents/user_1/active_rx.pdf",
            original_filename="active_rx.pdf",
            content_type="application/pdf",
            size_bytes=10,
        )
        active_rx = PrescriptionAnalysis.objects.create(
            owner=self.user,
            document=rx_doc,
            status=PrescriptionAnalysis.ProcessingStatus.COMPLETED,
            is_expired=False,
            model_name="gemini-3.1-flash-lite",
        )
        expired_rx = PrescriptionAnalysis.objects.create(
            owner=self.user,
            document=rx_doc,
            status=PrescriptionAnalysis.ProcessingStatus.COMPLETED,
            is_expired=True,
            model_name="gemini-3.1-flash-lite",
        )
        MedicationWarning.objects.create(
            analysis=active_rx,
            warning_type=MedicationWarning.WarningType.ALLERGY,
            severity=MedicationWarning.Severity.CRITICAL,
            title="Allergy risk",
            message="Active allergy conflict.",
        )
        MedicationWarning.objects.create(
            analysis=expired_rx,
            warning_type=MedicationWarning.WarningType.ALLERGY,
            severity=MedicationWarning.Severity.HIGH,
            title="Old allergy risk",
            message="Expired prescription alert.",
        )

        # Caregiver has NO HealthProfile and DOES have MEDICATIONS permission
        caregiver, cg_client = self._create_second_user_client("caregiver-user", "caregiver@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Home Care")
        invite_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {"display_name": "Sam", "email": caregiver.email, "role": FamilyMembership.Role.CAREGIVER},
            format="json",
        )
        tok = invite_res.data["token"]
        accept_res = cg_client.post(f"/api/v1/family-care/invitations/{tok}/accept/")
        self.assertEqual(accept_res.status_code, 200)

        shared_res = cg_client.get("/api/v1/family-care/shared-with-me/")
        self.assertEqual(shared_res.status_code, 200)
        self.assertEqual(len(shared_res.data), 1)
        self.assertEqual(shared_res.data[0]["urgent_alert_count"], 1)

        # Also ensure overview works for caregiver with medications + symptoms
        membership_id = accept_res.data["membership_id"]
        overview_res = cg_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(overview_res.status_code, 200)
        self.assertIsNotNone(overview_res.data["medications"])
        self.assertIsNotNone(overview_res.data["symptoms"])
        self.assertIsNotNone(overview_res.data["weekly_progress"])
