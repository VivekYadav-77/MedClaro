from django.contrib.auth import get_user_model
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from future_modules.models import PartnerConnection

from .models import AdminAuditLog


User = get_user_model()


class AdminPanelApiTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="common-user",
            email="common@example.com",
            password="test-password-123",
        )
        self.staff = User.objects.create_user(
            username="staff-user",
            email="staff@example.com",
            password="test-password-123",
            is_staff=True,
        )
        self.superuser = User.objects.create_superuser(
            username="super-admin",
            email="admin@example.com",
            password="test-password-123",
        )

    def _auth(self, user):
        token, _ = Token.objects.get_or_create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_django_default_admin_is_disabled(self):
        response = self.client.get("/admin/")
        self.assertEqual(response.status_code, 404)

    def test_common_user_blocked_from_all_admin_endpoints(self):
        self._auth(self.user)
        endpoints = [
            "/api/v1/admin/overview/",
            "/api/v1/admin/users/",
            "/api/v1/admin/future-scope/",
            "/api/v1/admin/future-scope/partners/",
            "/api/v1/admin/education/",
            "/api/v1/admin/system-health/",
            "/api/v1/admin/audit-logs/",
            "/api/v1/release-readiness/plan/",
            "/api/v1/future-modules/strategy/",
            "/api/v1/future-modules/status/",
            "/api/v1/future-modules/roadmap/",
            "/api/v1/future-modules/integration-boundaries/",
            "/api/v1/future-modules/partner-connections/",
        ]
        for url in endpoints:
            self.assertEqual(self.client.get(url).status_code, 403, msg=f"Expected 403 on {url}")

    def test_admin_overview_and_system_health_expose_no_secrets(self):
        self._auth(self.superuser)
        ov = self.client.get("/api/v1/admin/overview/")
        self.assertEqual(ov.status_code, 200)
        self.assertIn("users", ov.data)
        self.assertEqual(ov.data["future_scope"]["hidden_modules"], ["hospitals", "pharmacy"])

        sys_health = self.client.get("/api/v1/admin/system-health/")
        self.assertEqual(sys_health.status_code, 200)
        self.assertTrue(sys_health.data["security"]["django_default_admin_disabled"])
        for mod in sys_health.data["gemini_modules"]:
            self.assertIn("configured", mod)
            self.assertNotIn("api_key", mod)

    def test_staff_cannot_promote_to_staff_but_superuser_can(self):
        self._auth(self.staff)
        denied = self.client.patch(
            f"/api/v1/admin/users/{self.user.id}/",
            {"is_staff": True},
            format="json",
        )
        self.assertEqual(denied.status_code, 403)

        self._auth(self.superuser)
        allowed = self.client.patch(
            f"/api/v1/admin/users/{self.user.id}/",
            {"is_staff": True},
            format="json",
        )
        self.assertEqual(allowed.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_staff)
        self.assertTrue(AdminAuditLog.objects.filter(action="user_updated", target_id=str(self.user.id)).exists())

        # Self-demotion & self-deactivation blocked
        self.assertEqual(
            self.client.patch(f"/api/v1/admin/users/{self.superuser.id}/", {"is_staff": False}, format="json").status_code,
            400,
        )
        self.assertEqual(
            self.client.patch(f"/api/v1/admin/users/{self.superuser.id}/", {"is_active": False}, format="json").status_code,
            400,
        )

    def test_future_scope_manages_hospitals_and_pharmacy_and_logs_audit(self):
        self._auth(self.superuser)
        res = self.client.get("/api/v1/admin/future-scope/")
        self.assertEqual(res.status_code, 200)
        partner_types = [b["partner_type"] for b in res.data["boundaries"]]
        self.assertEqual(partner_types[:2], ["hospital", "pharmacy"])

        created = self.client.post(
            "/api/v1/admin/future-scope/partners/",
            {
                "partner_type": "hospital",
                "provider_name": "Future Hospital Pilot",
                "consent_scopes": ["doctor_summary"],
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(PartnerConnection.objects.count(), 1)
        self.assertTrue(AdminAuditLog.objects.filter(action="partner_created").exists())

    def test_education_cms_crud_and_audit(self):
        self._auth(self.superuser)
        created = self.client.post(
            "/api/v1/admin/education/",
            {
                "title": "Admin Reviewed Article",
                "content_type": "article",
                "audience": "general",
                "summary": "Clear summary for patients.",
                "medical_review_status": "reviewed",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        art_id = created.data["id"]
        self.assertEqual(self.client.delete(f"/api/v1/admin/education/{art_id}/").status_code, 204)
        self.assertTrue(AdminAuditLog.objects.filter(action="education_deleted").exists())
