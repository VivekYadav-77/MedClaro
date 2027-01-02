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
        self.assertIn("care_brief", overview_res.data)
        self.assertEqual(overview_res.data["care_brief"]["status"], "attention")

    def test_duplicate_invite_email_mismatch_resend_presets_leave_archive_and_audit_filter(self):
        loved_one, lo_client = self._create_second_user_client("loved-one", "loved@example.com")
        stranger, stranger_client = self._create_second_user_client("other-person", "other@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Close Family")

        # Custom permissions at invite time
        inv1 = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Loved One",
                "email": loved_one.email,
                "role": FamilyMembership.Role.CHILD,
                "permissions": [PermissionGrant.Permission.EMERGENCY_PROFILE],
            },
            format="json",
        )
        self.assertEqual(inv1.status_code, 201)
        tok1 = inv1.data["token"]
        membership_id = inv1.data["membership"]["id"]

        # Duplicate pending email blocked
        dup = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {"display_name": "Dup", "email": loved_one.email, "role": FamilyMembership.Role.CAREGIVER},
            format="json",
        )
        self.assertEqual(dup.status_code, 400)

        # Mismatched email rejected on accept & decline
        bad_accept = stranger_client.post(f"/api/v1/family-care/invitations/{tok1}/accept/")
        self.assertEqual(bad_accept.status_code, 400)
        bad_decline = stranger_client.post(f"/api/v1/family-care/invitations/{tok1}/decline/")
        self.assertEqual(bad_decline.status_code, 400)

        # Resend refreshes token
        resend = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{membership_id}/resend/"
        )
        self.assertEqual(resend.status_code, 200)
        tok2 = resend.data["token"]
        self.assertNotEqual(tok1, tok2)

        # Correct recipient accepts new token
        acc = lo_client.post(f"/api/v1/family-care/invitations/{tok2}/accept/")
        self.assertEqual(acc.status_code, 200)

        # Emergency-only care_brief stays strictly limited
        ov_limited = lo_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(ov_limited.status_code, 200)
        self.assertEqual(ov_limited.data["care_brief"]["status"], "limited")
        self.assertIsNotNone(ov_limited.data["emergency_profile"])
        self.assertIsNone(ov_limited.data["reports"])

        # Apply preset with 7-day expiry
        preset_res = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{membership_id}/apply-preset/",
            {"preset": "doctor_visit", "expires_in_days": 7},
            format="json",
        )
        self.assertEqual(preset_res.status_code, 200)
        ov_doc = lo_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertIsNotNone(ov_doc.data["reports"])
        self.assertIsNone(ov_doc.data["journal"])

        # Audit category filter
        views_audit = self.client.get(f"/api/v1/family-care/circles/{circle.id}/audit/?category=views")
        self.assertEqual(views_audit.status_code, 200)
        self.assertTrue(all(ev["action"] == "viewed_shared_profile" for ev in views_audit.data))

        perms_audit = self.client.get(
            f"/api/v1/family-care/circles/{circle.id}/audit/?category=permissions"
        )
        self.assertEqual(perms_audit.status_code, 200)
        self.assertTrue(any(ev["action"] == "permission_preset_applied" for ev in perms_audit.data))

        # Loved one leaves circle cleanly
        leave_res = lo_client.post(f"/api/v1/family-care/shared-with-me/{membership_id}/leave/")
        self.assertEqual(leave_res.status_code, 200)
        after_leave = lo_client.get(f"/api/v1/family-care/shared-with-me/{membership_id}/overview/")
        self.assertEqual(after_leave.status_code, 403)

        # Owner archives circle
        arch_res = self.client.post(f"/api/v1/family-care/circles/{circle.id}/archive/")
        self.assertEqual(arch_res.status_code, 200)
        circles_list = self.client.get("/api/v1/family-care/circles/")
        self.assertEqual(circles_list.data, [])

    def test_hub_dashboard_surfaces_family_updates(self):
        loved_one, lo_client = self._create_second_user_client("hub-rel", "hubrel@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Hub Circle")
        self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {"display_name": "Hub Rel", "email": loved_one.email, "role": FamilyMembership.Role.CHILD},
            format="json",
        )
        dash = lo_client.get("/api/v1/health-hub/dashboard/")
        self.assertEqual(dash.status_code, 200)
        self.assertTrue(any(item["kind"] == "pending_invite" for item in dash.data["family_updates"]))

    def test_mutual_accept_and_unified_connections(self):
        partner, partner_client = self._create_second_user_client("partner-a", "partner@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Our Home")

        inv = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Partner",
                "email": partner.email,
                "role": FamilyMembership.Role.CAREGIVER,
                "request_mutual": True,
            },
            format="json",
        )
        self.assertEqual(inv.status_code, 201)
        self.assertTrue(inv.data["request_mutual"])
        tok = inv.data["token"]

        preview = partner_client.get(f"/api/v1/family-care/invitations/{tok}/preview/")
        self.assertEqual(preview.status_code, 200)
        self.assertTrue(preview.data["request_mutual"])

        accept = partner_client.post(
            f"/api/v1/family-care/invitations/{tok}/accept/",
            {"share_back": True, "share_back_preset": "full_family"},
            format="json",
        )
        self.assertEqual(accept.status_code, 200)
        self.assertTrue(accept.data["is_mutual"])

        # Both users see a single unified mutual connection card
        conn_owner = self.client.get("/api/v1/family-care/connections/")
        self.assertEqual(conn_owner.status_code, 200)
        self.assertEqual(len(conn_owner.data), 1)
        self.assertEqual(conn_owner.data[0]["direction"], "mutual")
        self.assertIsNotNone(conn_owner.data[0]["their_grant_to_me"])
        self.assertIsNotNone(conn_owner.data[0]["my_grant_to_them"])

        conn_partner = partner_client.get("/api/v1/family-care/connections/")
        self.assertEqual(conn_partner.status_code, 200)
        self.assertEqual(len(conn_partner.data), 1)
        self.assertEqual(conn_partner.data[0]["direction"], "mutual")

    def test_one_way_upgraded_via_share_back_and_full_overview(self):
        from daily_health.models import LifestylePlan
        from report_analysis.models import BiomarkerResult

        report = ReportAnalysis.objects.filter(owner=self.user).first()
        report.food_guidance = ["Cut back on fried foods"]
        report.lifestyle_guidance = ["Walk 30 mins daily"]
        report.save(update_fields=["food_guidance", "lifestyle_guidance"])
        BiomarkerResult.objects.create(
            analysis=report,
            name="LDL Cholesterol",
            value="154",
            unit="mg/dL",
            normal_range="< 100",
            status=BiomarkerResult.MarkerStatus.HIGH,
            severity=2,
            summary="Slightly above target",
        )
        med = Medication.objects.filter(owner=self.user).first()
        med.usage_guidance = "Take after dinner"
        med.side_effects = ["Mild dizziness"]
        med.save(update_fields=["usage_guidance", "side_effects"])
        LifestylePlan.objects.create(
            owner=self.user,
            plan_type=LifestylePlan.PlanType.DIET,
            title="Heart-friendly Vegetarian Plan",
            summary="Lower LDL with oats and lentils.",
            recommendations=["Include oats for breakfast"],
            model_name="gemini-3.1-flash-lite",
        )

        relative, rel_client = self._create_second_user_client("rel-full", "relfull@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="Full Share")
        inv = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Full Rel",
                "email": relative.email,
                "role": FamilyMembership.Role.CAREGIVER,
                "permissions": list(
                    [
                        PermissionGrant.Permission.PROFILE,
                        PermissionGrant.Permission.REPORTS,
                        PermissionGrant.Permission.MEDICATIONS,
                    ]
                ),
            },
            format="json",
        )
        acc = rel_client.post(
            f"/api/v1/family-care/invitations/{inv.data['token']}/accept/",
            {"share_back": False},
            format="json",
        )
        self.assertFalse(acc.data["is_mutual"])
        mem_id = acc.data["membership_id"]

        # One-way first
        conn_rel = rel_client.get("/api/v1/family-care/connections/")
        self.assertEqual(conn_rel.data[0]["direction"], "incoming")

        # Upgrade via share-back
        sb = rel_client.post(
            f"/api/v1/family-care/shared-with-me/{mem_id}/share-back/",
            {"preset": "caregiver"},
            format="json",
        )
        self.assertEqual(sb.status_code, 200)
        self.assertTrue(sb.data["is_mutual"])
        conn_rel_after = rel_client.get("/api/v1/family-care/connections/")
        self.assertEqual(conn_rel_after.data[0]["direction"], "mutual")

        # Full overview includes biomarkers, guidance, side effects, lifestyle plans
        ov = rel_client.get(f"/api/v1/family-care/shared-with-me/{mem_id}/overview/")
        self.assertEqual(ov.status_code, 200)
        self.assertEqual(ov.data["reports"]["active"][0]["biomarkers"][0]["name"], "LDL Cholesterol")
        self.assertEqual(ov.data["reports"]["active"][0]["food_guidance"], ["Cut back on fried foods"])
        self.assertEqual(ov.data["top_abnormal_biomarkers"][0]["name"], "LDL Cholesterol")
        self.assertEqual(ov.data["medications"]["active"][0]["usage_guidance"], "Take after dinner")
        self.assertEqual(ov.data["medications"]["active"][0]["side_effects"], ["Mild dizziness"])
        self.assertEqual(len(ov.data["lifestyle_plans"]), 1)
        # Denied sections remain strictly None
        self.assertIsNone(ov.data["trends"])
        self.assertIsNone(ov.data["journal"])

    def test_care_circle_ai_is_permission_gated_and_audited_without_raw_question(self):
        from unittest.mock import patch

        relative, rel_client = self._create_second_user_client("ai-rel", "airel@example.com")
        circle = FamilyCircle.objects.create(owner=self.user, name="AI Circle")
        inv = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "AI Rel",
                "email": relative.email,
                "role": FamilyMembership.Role.CAREGIVER,
                "permissions": [PermissionGrant.Permission.REPORTS],
            },
            format="json",
        )
        acc = rel_client.post(f"/api/v1/family-care/invitations/{inv.data['token']}/accept/")
        mem_id = acc.data["membership_id"]

        secret_question = "Tell me about my sensitive private question XYZ123"
        with patch("family_care.services._call_gemini_family_ai", return_value=""):
            res = rel_client.post(
                f"/api/v1/family-care/shared-with-me/{mem_id}/ask/",
                {"question": secret_question},
                format="json",
            )
        self.assertEqual(res.status_code, 200)
        self.assertIn("answer", res.data)
        self.assertIn("reports", res.data["allowed_permissions"])
        self.assertIn("journal", res.data["hidden_permissions"])
        self.assertIn("Not currently shared with you", res.data["answer"])

        # Audited under category=ai without storing raw question text
        ai_audit = self.client.get(f"/api/v1/family-care/circles/{circle.id}/audit/?category=ai")
        self.assertEqual(ai_audit.status_code, 200)
        self.assertEqual(len(ai_audit.data), 1)
        self.assertNotIn("XYZ123", str(ai_audit.data[0]))

        # Stranger blocked
        _, stranger_client = self._create_second_user_client("ai-stranger", "aistr@example.com")
        blocked = stranger_client.post(
            f"/api/v1/family-care/shared-with-me/{mem_id}/ask/",
            {"question": "Hi"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 403)

    def test_emergency_share_live_sync_and_snapshot_refresh(self):
        # Default live-synced card reflects newly added allergy immediately
        create_live = self.client.post(
            "/api/v1/family-care/emergency-shares/",
            {"expires_in_hours": 24, "label": "Live card"},
            format="json",
        )
        self.assertEqual(create_live.status_code, 201)
        self.assertTrue(create_live.data["keep_synced"])
        live_token = create_live.data["token"]

        profile = self.user.health_profile
        Allergy.objects.create(profile=profile, name="Sulfa", severity="high")

        pub_live = self.client.get(f"/api/v1/family-care/emergency-shares/{live_token}/public/")
        self.assertEqual(pub_live.status_code, 200)
        self.assertIn("Sulfa", [a["name"] for a in pub_live.data["allergies"]])
        share_obj = EmergencyProfileShare.objects.get(token=live_token)
        self.assertEqual(share_obj.access_count, 1)

        # Lock as snapshot via PATCH, then add another allergy — snapshot stays frozen until refresh
        patch_res = self.client.patch(
            f"/api/v1/family-care/emergency-shares/{live_token}/",
            {"keep_synced": False},
            format="json",
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertFalse(patch_res.data["keep_synced"])

        Allergy.objects.create(profile=profile, name="Latex", severity="moderate")
        pub_frozen = self.client.get(f"/api/v1/family-care/emergency-shares/{live_token}/public/")
        self.assertNotIn("Latex", [a["name"] for a in pub_frozen.data["allergies"]])

        # Explicit refresh updates snapshot
        ref_res = self.client.post(
            f"/api/v1/family-care/emergency-shares/{live_token}/refresh/",
            {},
            format="json",
        )
        self.assertEqual(ref_res.status_code, 200)
        pub_refreshed = self.client.get(f"/api/v1/family-care/emergency-shares/{live_token}/public/")
        self.assertIn("Latex", [a["name"] for a in pub_refreshed.data["allergies"]])

    def test_care_schedule_and_wearables_permissions_gate_overview(self):
        from future_modules.models import Appointment, VaccinationRecord, WearableDailySummary

        Appointment.objects.create(
            owner=self.user,
            title="Annual Cardiology Check",
            doctor_name="Dr. Meera",
            appointment_at=timezone.now() + timedelta(days=5),
        )
        VaccinationRecord.objects.create(
            owner=self.user,
            vaccine_name="Flu Shot",
            next_due_on=date.today() + timedelta(days=10),
        )
        WearableDailySummary.objects.create(
            owner=self.user,
            recorded_on=date.today(),
            steps=8200,
            sleep_hours="7.4",
            resting_heart_rate=64,
        )

        circle = FamilyCircle.objects.create(owner=self.user, name="Care Circle")
        relative, rel_client = self._create_second_user_client("care-rel", "carerel@example.com")
        inv = self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/invite/",
            {
                "display_name": "Care Relative",
                "email": relative.email,
                "role": FamilyMembership.Role.CAREGIVER,
                "permissions": [PermissionGrant.Permission.PROFILE],
            },
            format="json",
        )
        acc = rel_client.post(f"/api/v1/family-care/invitations/{inv.data['token']}/accept/")
        mem_id = acc.data["membership_id"]

        # Without care_schedule / wearables grants -> hidden
        ov_hidden = rel_client.get(f"/api/v1/family-care/shared-with-me/{mem_id}/overview/")
        self.assertEqual(ov_hidden.status_code, 200)
        self.assertIsNone(ov_hidden.data["care_schedule"])
        self.assertIsNone(ov_hidden.data["wearables"])

        # Enable care_schedule & wearables
        self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{mem_id}/permissions/",
            {"permission": PermissionGrant.Permission.CARE_SCHEDULE, "is_allowed": True},
            format="json",
        )
        self.client.post(
            f"/api/v1/family-care/circles/{circle.id}/members/{mem_id}/permissions/",
            {"permission": PermissionGrant.Permission.WEARABLES, "is_allowed": True},
            format="json",
        )
        ov_visible = rel_client.get(f"/api/v1/family-care/shared-with-me/{mem_id}/overview/")
        self.assertEqual(ov_visible.status_code, 200)
        self.assertEqual(ov_visible.data["care_schedule"]["appointments"][0]["title"], "Annual Cardiology Check")
        self.assertEqual(ov_visible.data["care_schedule"]["due_or_overdue_count"], 1)
        self.assertEqual(ov_visible.data["wearables"]["weekly_averages"]["avg_steps"], 8200)

    def test_shared_document_preview_enforces_owner_and_permission_boundaries(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.test import override_settings

        with override_settings(MEDIA_ROOT="test_media"):
            lab_doc = MedicalDocument.objects.create(
                owner=self.user,
                title="Shareable Lab PDF",
                document_type=MedicalDocument.DocumentType.LAB_REPORT,
                file=SimpleUploadedFile("lab.pdf", b"%PDF-1.4 shared lab", content_type="application/pdf"),
                original_filename="lab.pdf",
                content_type="application/pdf",
                size_bytes=19,
            )
            ins_doc = MedicalDocument.objects.create(
                owner=self.user,
                title="Private Policy PDF",
                document_type=MedicalDocument.DocumentType.INSURANCE,
                file=SimpleUploadedFile("policy.pdf", b"%PDF-1.4 private", content_type="application/pdf"),
                original_filename="policy.pdf",
                content_type="application/pdf",
                size_bytes=16,
            )

            circle = FamilyCircle.objects.create(owner=self.user, name="Doc Share Circle")
            relative, rel_client = self._create_second_user_client("doc-rel", "docrel@example.com")
            inv = self.client.post(
                f"/api/v1/family-care/circles/{circle.id}/invite/",
                {
                    "display_name": "Doc Relative",
                    "email": relative.email,
                    "role": FamilyMembership.Role.CAREGIVER,
                    "permissions": [PermissionGrant.Permission.REPORTS],
                },
                format="json",
            )
            acc = rel_client.post(f"/api/v1/family-care/invitations/{inv.data['token']}/accept/")
            mem_id = acc.data["membership_id"]

            # Authorized lab preview -> 200 + audit
            ok = rel_client.get(
                f"/api/v1/family-care/shared-with-me/{mem_id}/documents/{lab_doc.id}/preview/"
            )
            self.assertEqual(ok.status_code, 200)
            self.assertTrue(
                FamilyAccessAudit.objects.filter(circle=circle, action="previewed_shared_document").exists()
            )
            ok.close()

            # Private insurance document blocked -> 403
            blocked_ins = rel_client.get(
                f"/api/v1/family-care/shared-with-me/{mem_id}/documents/{ins_doc.id}/preview/"
            )
            self.assertEqual(blocked_ins.status_code, 403)

            # Revoke reports permission -> 403
            self.client.post(
                f"/api/v1/family-care/circles/{circle.id}/members/{mem_id}/permissions/",
                {"permission": PermissionGrant.Permission.REPORTS, "is_allowed": False},
                format="json",
            )
            blocked_lab = rel_client.get(
                f"/api/v1/family-care/shared-with-me/{mem_id}/documents/{lab_doc.id}/preview/"
            )
            self.assertEqual(blocked_lab.status_code, 403)

            # Stranger blocked -> 403
            _, stranger_client = self._create_second_user_client("doc-stranger", "docstr@example.com")
            stranger = stranger_client.get(
                f"/api/v1/family-care/shared-with-me/{mem_id}/documents/{lab_doc.id}/preview/"
            )
            self.assertEqual(stranger.status_code, 403)

    def test_doctor_summary_includes_care_center_enrichment(self):
        from future_modules.models import Appointment, VaccinationRecord, WearableDailySummary

        Appointment.objects.create(
            owner=self.user,
            title="Lipid Follow-Up",
            doctor_name="Dr. Sen",
            appointment_at=timezone.now() + timedelta(days=7),
        )
        VaccinationRecord.objects.create(
            owner=self.user,
            vaccine_name="Tdap Booster",
            next_due_on=date.today() + timedelta(days=14),
        )
        WearableDailySummary.objects.create(
            owner=self.user,
            recorded_on=date.today(),
            steps=7500,
            sleep_hours="7.0",
        )

        res = self.client.post("/api/v1/family-care/doctor-summaries/", {}, format="json")
        self.assertEqual(res.status_code, 201)
        payload = res.data["summary_payload"]
        self.assertEqual(payload["upcoming_appointments"][0]["title"], "Lipid Follow-Up")
        self.assertEqual(payload["vaccination_highlights"][0]["vaccine_name"], "Tdap Booster")
        self.assertEqual(payload["wearable_7d_averages"]["avg_steps"], 7500)
