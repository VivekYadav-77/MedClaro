from django.contrib.auth import get_user_model
from rest_framework import serializers

from future_modules.models import (
    HealthEducationContent,
    PartnerConnection,
    PartnerIntegrationBoundary,
)

from .models import AdminAuditLog


User = get_user_model()


class AdminUserListSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    document_count = serializers.IntegerField(read_only=True, default=0)
    profile_completion = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "full_name",
            "is_active",
            "is_staff",
            "is_superuser",
            "date_joined",
            "last_login",
            "document_count",
            "profile_completion",
        ]
        read_only_fields = fields

    def get_full_name(self, obj) -> str:
        return obj.get_full_name().strip() or obj.username

    def get_profile_completion(self, obj) -> int:
        profile = getattr(obj, "health_profile", None)
        return profile.completion_percentage if profile else 0


class AdminUserUpdateSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    is_staff = serializers.BooleanField(required=False)


class AdminEducationSerializer(serializers.ModelSerializer):
    class Meta:
        model = HealthEducationContent
        fields = [
            "id",
            "title",
            "content_type",
            "audience",
            "summary",
            "tags",
            "related_profile_fields",
            "medical_review_status",
            "source_note",
            "reading_minutes",
            "language",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class AdminPartnerBoundarySerializer(serializers.ModelSerializer):
    class Meta:
        model = PartnerIntegrationBoundary
        fields = [
            "id",
            "partner_type",
            "inbound_data",
            "outbound_data",
            "consent_required",
            "permission_boundary",
            "audit_events",
            "status",
        ]
        read_only_fields = ["id", "partner_type"]


class AdminPartnerConnectionSerializer(serializers.ModelSerializer):
    owner_username = serializers.CharField(source="owner.username", read_only=True)

    class Meta:
        model = PartnerConnection
        fields = [
            "id",
            "owner",
            "owner_username",
            "partner_type",
            "provider_name",
            "consent_scopes",
            "shared_document_ids",
            "status",
            "last_shared_at",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "owner", "owner_username", "created_at", "updated_at"]


class AdminAuditLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.SerializerMethodField()

    class Meta:
        model = AdminAuditLog
        fields = ["id", "actor_username", "action", "target_type", "target_id", "summary", "metadata", "created_at"]

    def get_actor_username(self, obj) -> str:
        return obj.actor.username if obj.actor else "system"
