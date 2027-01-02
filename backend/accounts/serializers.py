from pathlib import Path
import re
from zoneinfo import available_timezones

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import UserAccount, get_or_create_account


User = get_user_model()

MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_AVATAR_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_AVATAR_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
}
USERNAME_PATTERN = re.compile(r"^[\w.@+-]+$")
PHONE_PATTERN = re.compile(r"^[0-9+\-\s().]{5,32}$")
VALID_TIMEZONES = available_timezones() | {"UTC"}


def _detect_image_content_type(header: bytes) -> str | None:
    if header.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if header.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "image/webp"
    return None


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    display_name = serializers.SerializerMethodField()
    avatar_url = serializers.SerializerMethodField()
    phone_number = serializers.SerializerMethodField()
    bio = serializers.SerializerMethodField()
    timezone = serializers.SerializerMethodField()
    account_updated_at = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "full_name",
            "display_name",
            "avatar_url",
            "phone_number",
            "bio",
            "timezone",
            "is_staff",
            "is_superuser",
            "date_joined",
            "last_login",
            "account_updated_at",
        ]
        read_only_fields = fields

    def _get_account(self, obj) -> UserAccount | None:
        return getattr(obj, "account", None)

    def get_full_name(self, obj) -> str:
        return obj.get_full_name().strip()

    def get_display_name(self, obj) -> str:
        return obj.get_full_name().strip() or obj.get_username()

    def get_avatar_url(self, obj) -> str | None:
        account = self._get_account(obj)
        if not account or not account.has_avatar:
            return None
        path = f"/api/v1/accounts/avatars/{account.avatar_id}/"
        request = self.context.get("request")
        return request.build_absolute_uri(path) if request else path

    def get_phone_number(self, obj) -> str:
        account = self._get_account(obj)
        return account.phone_number if account else ""

    def get_bio(self, obj) -> str:
        account = self._get_account(obj)
        return account.bio if account else ""

    def get_timezone(self, obj) -> str:
        account = self._get_account(obj)
        return account.timezone if account else "UTC"

    def get_account_updated_at(self, obj):
        account = self._get_account(obj)
        return account.updated_at if account else None


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = User
        fields = ["id", "username", "email", "first_name", "last_name", "password"]

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if normalized and User.objects.filter(email__iexact=normalized).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return normalized

    def create(self, validated_data):
        password = validated_data.pop("password")
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        get_or_create_account(user)
        return user


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        identifier = (attrs.get("username") or "").strip()
        password = attrs.get("password") or ""
        username = identifier

        if "@" in identifier:
            matched_users = User.objects.filter(email__iexact=identifier)[:2]
            if len(matched_users) == 1:
                username = matched_users[0].get_username()

        user = authenticate(username=username, password=password)
        if not user:
            raise serializers.ValidationError("Unable to log in with provided credentials.")
        if not user.is_active:
            raise serializers.ValidationError("This account is inactive.")
        attrs["user"] = user
        return attrs


class AccountUpdateSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(max_length=254, allow_blank=True, required=False)
    first_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    last_name = serializers.CharField(max_length=150, allow_blank=True, required=False)
    phone_number = serializers.CharField(max_length=32, allow_blank=True, required=False)
    bio = serializers.CharField(max_length=240, allow_blank=True, required=False)
    timezone = serializers.CharField(max_length=64, required=False)
    current_password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    def validate_username(self, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise serializers.ValidationError("Username must be at least 3 characters.")
        if not USERNAME_PATTERN.match(cleaned):
            raise serializers.ValidationError(
                "Username may contain only letters, numbers, and @/./+/-/_ characters."
            )
        user = self.context["request"].user
        if User.objects.filter(username__iexact=cleaned).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("This username is already taken.")
        return cleaned

    def validate_email(self, value: str) -> str:
        cleaned = value.strip().lower()
        user = self.context["request"].user
        if cleaned and User.objects.filter(email__iexact=cleaned).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return cleaned

    def validate_phone_number(self, value: str) -> str:
        cleaned = value.strip()
        if cleaned and not PHONE_PATTERN.match(cleaned):
            raise serializers.ValidationError("Enter a valid phone number.")
        return cleaned

    def validate_timezone(self, value: str) -> str:
        cleaned = value.strip()
        if cleaned and cleaned not in VALID_TIMEZONES:
            raise serializers.ValidationError("Select a valid timezone.")
        return cleaned or "UTC"

    def validate(self, attrs):
        user = self.context["request"].user
        new_email = attrs.get("email")
        email_changed = (
            new_email is not None
            and new_email.strip().lower() != (user.email or "").strip().lower()
        )
        if email_changed:
            current_password = attrs.get("current_password") or ""
            if not current_password:
                raise serializers.ValidationError(
                    {"current_password": "Enter your current password to change your email address."}
                )
            if not user.check_password(current_password):
                raise serializers.ValidationError(
                    {"current_password": "Your current password is incorrect."}
                )
        return attrs

    def save(self, **kwargs):
        user = self.context["request"].user
        validated = self.validated_data

        user_fields = []
        for field in ("username", "email", "first_name", "last_name"):
            if field in validated:
                value = validated[field]
                if field in ("first_name", "last_name"):
                    value = value.strip()
                if getattr(user, field) != value:
                    setattr(user, field, value)
                    user_fields.append(field)
        if user_fields:
            user.save(update_fields=user_fields)

        account = get_or_create_account(user)
        account_fields = []
        for field in ("phone_number", "bio", "timezone"):
            if field in validated:
                value = validated[field]
                if field == "bio":
                    value = value.strip()
                if getattr(account, field) != value:
                    setattr(account, field, value)
                    account_fields.append(field)
        if account_fields:
            account_fields.append("updated_at")
            account.save(update_fields=account_fields)

        # Ensure updated account is attached on user for serialization.
        user.account = account
        return user


class AvatarUploadSerializer(serializers.Serializer):
    avatar = serializers.FileField()

    def validate_avatar(self, uploaded_file):
        extension = Path(uploaded_file.name).suffix.lower()
        if extension not in ALLOWED_AVATAR_EXTENSIONS:
            raise serializers.ValidationError(
                "Unsupported image format. Please upload JPG, PNG, WebP, or GIF."
            )

        content_type = (getattr(uploaded_file, "content_type", "") or "").lower()
        if content_type and content_type not in ALLOWED_AVATAR_CONTENT_TYPES:
            raise serializers.ValidationError(
                "Unsupported image type. Please upload JPG, PNG, WebP, or GIF."
            )

        if uploaded_file.size > MAX_AVATAR_BYTES:
            raise serializers.ValidationError("Avatar image must be 5 MB or smaller.")

        pos = uploaded_file.tell() if hasattr(uploaded_file, "tell") else 0
        header = uploaded_file.read(16)
        if hasattr(uploaded_file, "seek"):
            uploaded_file.seek(pos)

        detected_type = _detect_image_content_type(header)
        if not detected_type:
            raise serializers.ValidationError(
                "The uploaded file does not appear to be a valid image."
            )

        self._detected_content_type = detected_type
        return uploaded_file


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    def validate_current_password(self, value: str) -> str:
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Your current password is incorrect.")
        return value

    def validate(self, attrs):
        user = self.context["request"].user
        new_password = attrs["new_password"]
        confirm_password = attrs.get("confirm_password")
        if confirm_password and new_password != confirm_password:
            raise serializers.ValidationError(
                {"confirm_password": "New passwords do not match."}
            )
        if attrs["current_password"] == new_password:
            raise serializers.ValidationError(
                {"new_password": "Choose a new password that is different from your current password."}
            )
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)})
        return attrs


class DeleteAccountSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    confirmation = serializers.CharField(write_only=True)

    def validate_current_password(self, value: str) -> str:
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Your current password is incorrect.")
        return value

    def validate_confirmation(self, value: str) -> str:
        if value.strip().upper() != "DELETE":
            raise serializers.ValidationError('Type "DELETE" to confirm account deletion.')
        return value
