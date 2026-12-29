import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import UserAccount


User = get_user_model()

# Minimal valid 1x1 PNG binary
VALID_PNG = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


class AccountApiTests(APITestCase):
    def setUp(self):
        self.temp_media = tempfile.mkdtemp(prefix="medclaro_account_tests_")
        self.override = override_settings(MEDIA_ROOT=self.temp_media)
        self.override.enable()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.temp_media, ignore_errors=True)

    def _create_authed_user(self, username="alice", email="alice@example.com", password="StrongPassword!23"):
        user = User.objects.create_user(
            username=username,
            email=email,
            first_name="Alice",
            last_name="Patel",
            password=password,
        )
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        return user, token

    def test_register_returns_user_and_token(self):
        response = self.client.post(
            "/api/v1/accounts/register/",
            {
                "username": "new-user",
                "email": "new@example.com",
                "first_name": "New",
                "last_name": "User",
                "password": "test-password-123",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertIn("token", response.data)
        self.assertEqual(response.data["user"]["display_name"], "New User")
        self.assertTrue(User.objects.filter(username="new-user").exists())
        self.assertTrue(UserAccount.objects.filter(user__username="new-user").exists())

    def test_login_returns_token_for_username_and_email(self):
        User.objects.create_user(
            username="login-user",
            email="login@example.com",
            password="test-password-123",
        )

        by_username = self.client.post(
            "/api/v1/accounts/login/",
            {"username": "login-user", "password": "test-password-123"},
            format="json",
        )
        self.assertEqual(by_username.status_code, 200)
        self.assertIn("token", by_username.data)

        by_email = self.client.post(
            "/api/v1/accounts/login/",
            {"username": "LOGIN@example.com", "password": "test-password-123"},
            format="json",
        )
        self.assertEqual(by_email.status_code, 200)
        self.assertEqual(by_email.data["user"]["username"], "login-user")

    def test_update_account_profile_fields_without_password(self):
        user, _token = self._create_authed_user()

        response = self.client.patch(
            "/api/v1/accounts/me/",
            {
                "first_name": "Alicia",
                "last_name": "Rao",
                "phone_number": "+91 98765 43210",
                "bio": "Tracking blood pressure and annual labs.",
                "timezone": "Asia/Kolkata",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["full_name"], "Alicia Rao")
        self.assertEqual(response.data["display_name"], "Alicia Rao")
        self.assertEqual(response.data["phone_number"], "+91 98765 43210")
        self.assertEqual(response.data["timezone"], "Asia/Kolkata")
        user.refresh_from_db()
        self.assertEqual(user.first_name, "Alicia")

    def test_email_change_requires_current_password(self):
        user, _token = self._create_authed_user()

        missing_pw = self.client.patch(
            "/api/v1/accounts/me/",
            {"email": "new-alice@example.com"},
            format="json",
        )
        self.assertEqual(missing_pw.status_code, 400)
        self.assertIn("current_password", missing_pw.data)

        wrong_pw = self.client.patch(
            "/api/v1/accounts/me/",
            {"email": "new-alice@example.com", "current_password": "wrong"},
            format="json",
        )
        self.assertEqual(wrong_pw.status_code, 400)

        ok = self.client.patch(
            "/api/v1/accounts/me/",
            {"email": "new-alice@example.com", "current_password": "StrongPassword!23"},
            format="json",
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["email"], "new-alice@example.com")
        user.refresh_from_db()
        self.assertEqual(user.email, "new-alice@example.com")

    def test_duplicate_username_and_email_rejected(self):
        User.objects.create_user(username="bob", email="bob@example.com", password="StrongPassword!23")
        self._create_authed_user()

        dup_user = self.client.patch("/api/v1/accounts/me/", {"username": "bob"}, format="json")
        self.assertEqual(dup_user.status_code, 400)

        dup_email = self.client.patch(
            "/api/v1/accounts/me/",
            {"email": "bob@example.com", "current_password": "StrongPassword!23"},
            format="json",
        )
        self.assertEqual(dup_email.status_code, 400)

    def test_upload_serve_and_delete_avatar(self):
        self._create_authed_user()

        upload = self.client.post(
            "/api/v1/accounts/me/avatar/",
            {"avatar": SimpleUploadedFile("avatar.png", VALID_PNG, content_type="image/png")},
            format="multipart",
        )
        self.assertEqual(upload.status_code, 200)
        avatar_url = upload.data["avatar_url"]
        self.assertIsNotNone(avatar_url)

        # Serve works without auth header (for browser <img> tags)
        anon = self.client.__class__()
        served = anon.get(avatar_url.replace("http://testserver", ""))
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/png")
        served.close()

        deleted = self.client.delete("/api/v1/accounts/me/avatar/")
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNone(deleted.data["avatar_url"])

        after_delete = anon.get(avatar_url.replace("http://testserver", ""))
        self.assertEqual(after_delete.status_code, 404)

    def test_rejects_fake_avatar_file(self):
        self._create_authed_user()

        bad = self.client.post(
            "/api/v1/accounts/me/avatar/",
            {"avatar": SimpleUploadedFile("fake.png", b"<script>alert(1)</script>", content_type="image/png")},
            format="multipart",
        )
        self.assertEqual(bad.status_code, 400)

    def test_change_password_rotates_token(self):
        user, old_token = self._create_authed_user()

        response = self.client.post(
            "/api/v1/accounts/change-password/",
            {
                "current_password": "StrongPassword!23",
                "new_password": "EvenStrongerPass!99",
                "confirm_password": "EvenStrongerPass!99",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        new_token = response.data["token"]
        self.assertNotEqual(new_token, old_token.key)
        self.assertFalse(Token.objects.filter(key=old_token.key).exists())
        user.refresh_from_db()
        self.assertTrue(user.check_password("EvenStrongerPass!99"))

    def test_delete_account_requires_confirmation_and_password(self):
        user, _token = self._create_authed_user()

        bad_confirm = self.client.post(
            "/api/v1/accounts/delete/",
            {"current_password": "StrongPassword!23", "confirmation": "nope"},
            format="json",
        )
        self.assertEqual(bad_confirm.status_code, 400)

        ok = self.client.post(
            "/api/v1/accounts/delete/",
            {"current_password": "StrongPassword!23", "confirmation": "DELETE"},
            format="json",
        )
        self.assertEqual(ok.status_code, 204)
        self.assertFalse(User.objects.filter(pk=user.pk).exists())
