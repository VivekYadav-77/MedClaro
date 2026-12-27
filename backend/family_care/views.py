from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet

from .models import (
    DoctorSummary,
    EmergencyProfileShare,
    FamilyCircle,
    FamilyInvitation,
    FamilyMembership,
)
from .serializers import (
    DoctorSummarySerializer,
    EmergencyProfileShareSerializer,
    EmergencyShareCreateSerializer,
    FamilyAccessAuditSerializer,
    FamilyCircleSerializer,
    FamilyInvitationSerializer,
    InviteMemberSerializer,
    PermissionGrantSerializer,
    PermissionToggleSerializer,
)
from .services import (
    accept_invitation,
    access_emergency_share,
    build_emergency_preview,
    build_family_dashboard,
    build_shared_overview,
    create_emergency_share,
    decline_invitation,
    generate_doctor_summary,
    get_pending_invitations_for_user,
    invite_member,
    list_shared_with_me,
    preview_invitation,
    revoke_membership,
    set_member_permission,
)


class FamilyDashboardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(build_family_dashboard(request.user))


class PendingInvitationsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        invitations = get_pending_invitations_for_user(request.user)
        return Response(FamilyInvitationSerializer(invitations, many=True).data)


class InvitationPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, token: str):
        invitation = get_object_or_404(
            FamilyInvitation.objects.select_related(
                "circle", "circle__owner", "membership", "membership__invited_by"
            ).prefetch_related("membership__permission_grants"),
            token=token,
        )
        return Response(preview_invitation(invitation))


class InvitationAcceptView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, token: str):
        invitation = get_object_or_404(
            FamilyInvitation.objects.select_related("circle", "membership"),
            token=token,
        )
        try:
            membership = accept_invitation(invitation, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "membership_id": membership.id,
                "circle_id": membership.circle_id,
                "circle_name": membership.circle.name,
                "status": membership.status,
            },
            status=status.HTTP_200_OK,
        )


class InvitationDeclineView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, token: str):
        invitation = get_object_or_404(
            FamilyInvitation.objects.select_related("circle", "membership"),
            token=token,
        )
        try:
            decline_invitation(invitation, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"detail": "Invitation declined."}, status=status.HTTP_200_OK)


class SharedWithMeListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(list_shared_with_me(request.user))


class SharedWithMeOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, membership_id: int):
        membership = get_object_or_404(
            FamilyMembership.objects.select_related("circle", "circle__owner").prefetch_related(
                "permission_grants"
            ),
            id=membership_id,
        )
        try:
            data = build_shared_overview(membership, request.user)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        return Response(data)


class FamilyCircleViewSet(ModelViewSet):
    serializer_class = FamilyCircleSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        return FamilyCircle.objects.filter(owner=self.request.user).prefetch_related(
            "memberships",
            "memberships__permission_grants",
            "memberships__invitation",
        )

    @action(detail=True, methods=["post"])
    def invite(self, request, pk=None):
        circle = self.get_object()
        serializer = InviteMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invitation = invite_member(circle, request.user, serializer.validated_data)
        return Response(FamilyInvitationSerializer(invitation).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="members/(?P<membership_id>[^/.]+)/permissions")
    def update_permission(self, request, pk=None, membership_id=None):
        circle = self.get_object()
        membership = get_object_or_404(FamilyMembership, circle=circle, id=membership_id)
        serializer = PermissionToggleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            grant = set_member_permission(
                membership=membership,
                actor=request.user,
                permission=serializer.validated_data["permission"],
                is_allowed=serializer.validated_data["is_allowed"],
                expires_in_days=serializer.validated_data.get("expires_in_days"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PermissionGrantSerializer(grant).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="members/(?P<membership_id>[^/.]+)/revoke")
    def revoke_member(self, request, pk=None, membership_id=None):
        circle = self.get_object()
        membership = get_object_or_404(FamilyMembership, circle=circle, id=membership_id)
        revoke_membership(membership, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["get"])
    def audit(self, request, pk=None):
        circle = self.get_object()
        return Response(FamilyAccessAuditSerializer(circle.audit_events.all(), many=True).data)


class DoctorSummaryViewSet(ModelViewSet):
    serializer_class = DoctorSummarySerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return DoctorSummary.objects.filter(owner=self.request.user)

    def create(self, request, *args, **kwargs):
        summary = generate_doctor_summary(request.user)
        return Response(DoctorSummarySerializer(summary).data, status=status.HTTP_201_CREATED)


class EmergencyProfileShareViewSet(ModelViewSet):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "head", "options"]
    lookup_field = "token"

    def get_queryset(self):
        return EmergencyProfileShare.objects.filter(owner=self.request.user)

    def get_serializer_class(self):
        if self.action == "create":
            return EmergencyShareCreateSerializer
        return EmergencyProfileShareSerializer

    @action(detail=False, methods=["get"])
    def preview(self, request):
        return Response(build_emergency_preview(request.user))

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        share = create_emergency_share(
            owner=request.user,
            expires_in_hours=serializer.validated_data["expires_in_hours"],
            label=serializer.validated_data.get("label") or "Emergency profile",
        )
        return Response(EmergencyProfileShareSerializer(share).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def revoke(self, request, token=None):
        share = self.get_object()
        share.is_active = False
        share.save(update_fields=["is_active"])
        return Response(EmergencyProfileShareSerializer(share).data)

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[AllowAny],
        authentication_classes=[],
    )
    def public(self, request, token=None):
        try:
            share = EmergencyProfileShare.objects.get(token=token, is_active=True)
        except EmergencyProfileShare.DoesNotExist:
            return Response({"detail": "Emergency profile not found."}, status=404)
        if share.expires_at <= timezone.now():
            return Response({"detail": "Emergency profile link expired."}, status=410)
        return Response(access_emergency_share(share))
