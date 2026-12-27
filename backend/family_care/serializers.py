from django.utils import timezone
from rest_framework import serializers

from .models import (
    DoctorSummary,
    EmergencyProfileShare,
    FamilyAccessAudit,
    FamilyCircle,
    FamilyInvitation,
    FamilyMembership,
    PermissionGrant,
)


class PermissionGrantSerializer(serializers.ModelSerializer):
    class Meta:
        model = PermissionGrant
        fields = ["id", "permission", "is_allowed", "expires_at", "created_at"]
        read_only_fields = ["id", "created_at"]


class PermissionToggleSerializer(serializers.Serializer):
    permission = serializers.ChoiceField(choices=PermissionGrant.Permission.choices)
    is_allowed = serializers.BooleanField()
    expires_in_days = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=365)


class FamilyMembershipSerializer(serializers.ModelSerializer):
    permission_grants = PermissionGrantSerializer(many=True, read_only=True)
    invitation_token = serializers.SerializerMethodField()
    invitation_status = serializers.SerializerMethodField()
    invite_path = serializers.SerializerMethodField()

    class Meta:
        model = FamilyMembership
        fields = [
            "id",
            "user",
            "display_name",
            "email",
            "role",
            "status",
            "accepted_at",
            "revoked_at",
            "created_at",
            "permission_grants",
            "invitation_token",
            "invitation_status",
            "invite_path",
        ]
        read_only_fields = [
            "id",
            "user",
            "status",
            "accepted_at",
            "revoked_at",
            "created_at",
            "permission_grants",
            "invitation_token",
            "invitation_status",
            "invite_path",
        ]

    def _get_invitation(self, obj):
        try:
            return obj.invitation
        except FamilyInvitation.DoesNotExist:
            return None

    def get_invitation_token(self, obj):
        invitation = self._get_invitation(obj)
        return invitation.token if invitation and invitation.status == FamilyInvitation.Status.PENDING else None

    def get_invitation_status(self, obj):
        invitation = self._get_invitation(obj)
        return invitation.status if invitation else None

    def get_invite_path(self, obj):
        token = self.get_invitation_token(obj)
        return f"/family?invite={token}" if token else None


class FamilyCircleSerializer(serializers.ModelSerializer):
    memberships = FamilyMembershipSerializer(many=True, read_only=True)

    class Meta:
        model = FamilyCircle
        fields = ["id", "name", "description", "is_active", "created_at", "updated_at", "memberships"]
        read_only_fields = ["id", "is_active", "created_at", "updated_at", "memberships"]

    def create(self, validated_data):
        from .services import create_family_circle

        return create_family_circle(
            owner=self.context["request"].user,
            name=validated_data["name"],
            description=validated_data.get("description", ""),
        )


class InviteMemberSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=160)
    email = serializers.EmailField(required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=FamilyMembership.Role.choices)
    expires_in_days = serializers.IntegerField(required=False, min_value=1, max_value=90, default=14)


class FamilyInvitationSerializer(serializers.ModelSerializer):
    membership = FamilyMembershipSerializer(read_only=True)
    circle_name = serializers.CharField(source="circle.name", read_only=True)
    invited_by_name = serializers.SerializerMethodField()
    invite_path = serializers.SerializerMethodField()
    is_expired = serializers.SerializerMethodField()

    class Meta:
        model = FamilyInvitation
        fields = [
            "id",
            "circle_name",
            "invited_by_name",
            "membership",
            "token",
            "invite_path",
            "status",
            "is_expired",
            "expires_at",
            "accepted_at",
            "revoked_at",
            "created_at",
        ]
        read_only_fields = fields

    def get_invited_by_name(self, obj):
        inviter = obj.membership.invited_by or obj.circle.owner
        full = inviter.get_full_name().strip() if hasattr(inviter, "get_full_name") else ""
        return full or inviter.get_username()

    def get_invite_path(self, obj):
        return f"/family?invite={obj.token}"

    def get_is_expired(self, obj):
        return obj.expires_at <= timezone.now()


class FamilyAccessAuditSerializer(serializers.ModelSerializer):
    class Meta:
        model = FamilyAccessAudit
        fields = ["id", "action", "summary", "metadata", "created_at"]
        read_only_fields = fields


class DoctorSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = DoctorSummary
        fields = [
            "id",
            "title",
            "summary_payload",
            "questions_for_doctor",
            "model_name",
            "prompt_version",
            "generated_at",
        ]
        read_only_fields = fields


class EmergencyProfileShareSerializer(serializers.ModelSerializer):
    is_expired = serializers.BooleanField(read_only=True)

    class Meta:
        model = EmergencyProfileShare
        fields = [
            "id",
            "label",
            "token",
            "qr_payload",
            "profile_payload",
            "is_active",
            "is_expired",
            "expires_at",
            "last_accessed_at",
            "created_at",
        ]
        read_only_fields = fields


class EmergencyShareCreateSerializer(serializers.Serializer):
    expires_in_hours = serializers.IntegerField(min_value=1, max_value=168, default=72)
    label = serializers.CharField(max_length=180, required=False, allow_blank=True, default="Emergency profile")
