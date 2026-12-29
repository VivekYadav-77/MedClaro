from pathlib import Path
import uuid

from django.conf import settings
from django.db import models


def avatar_upload_path(instance, filename: str) -> str:
    ext = Path(filename).suffix.lower() or ".jpg"
    return f"avatars/user_{instance.user_id}/{uuid.uuid4().hex}{ext}"


class UserAccount(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="account",
    )
    avatar = models.FileField(upload_to=avatar_upload_path, null=True, blank=True)
    avatar_id = models.UUIDField(null=True, blank=True, unique=True, db_index=True)
    avatar_content_type = models.CharField(max_length=64, blank=True)
    phone_number = models.CharField(max_length=32, blank=True)
    bio = models.CharField(max_length=240, blank=True)
    timezone = models.CharField(max_length=64, default="UTC")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "user account"
        verbose_name_plural = "user accounts"

    def __str__(self) -> str:
        return f"Account for {self.user}"

    @property
    def has_avatar(self) -> bool:
        return bool(self.avatar and self.avatar_id)

    def delete_avatar_file(self) -> None:
        if self.avatar:
            storage = self.avatar.storage
            name = self.avatar.name
            if name and storage.exists(name):
                storage.delete(name)


def get_or_create_account(user) -> UserAccount:
    account, _created = UserAccount.objects.get_or_create(user=user)
    return account
