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


class PermissionPresetSerializer(serializers.Serializer):
    preset = serializers.ChoiceField(
        choices=["emergency_only", "caregiver", "doctor_visit", "full_family", "pause_all"]
    )
    expires_in_days = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=365)


class FamilyMembershipSerializer(serializers.ModelSerializer):
    permission_grants = PermissionGrantSerializer(many=True, read_only=True)
    invitation_token = serializers.SerializerMethodField()
    invitation_status = serializers.SerializerMethodField()
    invitation_expired = serializers.SerializerMethodField()
    invite_path = serializers.SerializerMethodField()
    last_viewed_at = serializers.SerializerMethodField()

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
            "invitation_expired",
            "invite_path",
            "last_viewed_at",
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
            "invitation_expired",
            "invite_path",
            "last_viewed_at",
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

    def get_invitation_expired(self, obj):
        invitation = self._get_invitation(obj)
        if not invitation:
            return False
        return invitation.status == FamilyInvitation.Status.EXPIRED or (
            invitation.status == FamilyInvitation.Status.PENDING and invitation.expires_at <= timezone.now()
        )

    def get_invite_path(self, obj):
        token = self.get_invitation_token(obj)
        return f"/family?invite={token}" if token else None

    def get_last_viewed_at(self, obj):
        last_view = (
            obj.audit_events.filter(action="viewed_shared_profile")
            .order_by("-created_at")
            .values_list("created_at", flat=True)
            .first()
        )
        return last_view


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
    permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=PermissionGrant.Permission.choices),
        required=False,
    )
    request_mutual = serializers.BooleanField(required=False, default=False)


class AcceptInvitationSerializer(serializers.Serializer):
    share_back = serializers.BooleanField(required=False, default=False)
    share_back_preset = serializers.ChoiceField(
        choices=["emergency_only", "caregiver", "doctor_visit", "full_family"],
        required=False,
        default="full_family",
    )
    share_back_permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=PermissionGrant.Permission.choices),
        required=False,
    )


class ShareBackSerializer(serializers.Serializer):
    preset = serializers.ChoiceField(
        choices=["emergency_only", "caregiver", "doctor_visit", "full_family"],
        required=False,
        default="full_family",
    )
    permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=PermissionGrant.Permission.choices),
        required=False,
    )


class SharedAskSerializer(serializers.Serializer):
    question = serializers.CharField(min_length=2, max_length=1200)
    history = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        default=list,
    )


class FamilyInvitationSerializer(serializers.ModelSerializer):
    membership = FamilyMembershipSerializer(read_only=True)
    circle_name = serializers.CharField(source="circle.name", read_only=True)
    invited_by_name = serializers.SerializerMethodField()
    invite_path = serializers.SerializerMethodField()
    is_expired = serializers.SerializerMethodField()
    request_mutual = serializers.SerializerMethodField()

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
            "request_mutual",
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

    def get_request_mutual(self, obj):
        event = obj.membership.audit_events.filter(action="member_invited").order_by("-created_at").first()
        return bool((event.metadata or {}).get("request_mutual")) if event else False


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
            "keep_synced",
            "access_count",
            "last_refreshed_at",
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
    keep_synced = serializers.BooleanField(required=False, default=True)


class EmergencyShareUpdateSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=180, required=False, allow_blank=True)
    keep_synced = serializers.BooleanField(required=False)
