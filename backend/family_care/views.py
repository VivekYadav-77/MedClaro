from django.http import FileResponse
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
    AcceptInvitationSerializer,
    DoctorSummarySerializer,
    EmergencyProfileShareSerializer,
    EmergencyShareCreateSerializer,
    EmergencyShareUpdateSerializer,
    FamilyAccessAuditSerializer,
    FamilyCircleSerializer,
    FamilyInvitationSerializer,
    InviteMemberSerializer,
    PermissionGrantSerializer,
    PermissionPresetSerializer,
    PermissionToggleSerializer,
    ShareBackSerializer,
    SharedAskSerializer,
)
from .services import (
    accept_invitation,
    access_emergency_share,
    apply_permission_preset,
    archive_circle,
    ask_shared_health_assistant,
    build_emergency_preview,
    build_family_dashboard,
    build_shared_overview,
    create_emergency_share,
    decline_invitation,
    enable_share_back,
    generate_doctor_summary,
    get_circle_audit_events,
    get_pending_invitations_for_user,
    invite_member,
    leave_shared_circle,
    list_shared_with_me,
    list_unified_connections,
    open_shared_document_preview,
    preview_invitation,
    refresh_emergency_share,
    resend_invitation,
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
            FamilyInvitation.objects.select_related("circle", "circle__owner", "membership"),
            token=token,
        )
        serializer = AcceptInvitationSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        try:
            membership, reciprocal = accept_invitation(
                invitation,
                request.user,
                share_back=serializer.validated_data.get("share_back", False),
                share_back_preset=serializer.validated_data.get("share_back_preset"),
                share_back_permissions=serializer.validated_data.get("share_back_permissions"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "membership_id": membership.id,
                "circle_id": membership.circle_id,
                "circle_name": membership.circle.name,
                "status": membership.status,
                "is_mutual": reciprocal is not None,
                "reciprocal_membership_id": reciprocal.id if reciprocal else None,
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
        return Response(list_shared_with_me(request.user, request=request))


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
            data = build_shared_overview(membership, request.user, request=request)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        return Response(data)


class SharedWithMeDocumentPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, membership_id: int, document_id: int):
        membership = get_object_or_404(
            FamilyMembership.objects.select_related("circle", "circle__owner").prefetch_related(
                "permission_grants"
            ),
            id=membership_id,
        )
        try:
            document = open_shared_document_preview(membership, request.user, document_id)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except FileNotFoundError:
            return Response({"detail": "Document not found."}, status=status.HTTP_404_NOT_FOUND)
        return FileResponse(
            document.file.open("rb"),
            content_type=document.content_type or "application/octet-stream",
            as_attachment=False,
            filename=document.original_filename,
        )


class ConnectionsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(list_unified_connections(request.user, request=request))


class SharedWithMeShareBackView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, membership_id: int):
        membership = get_object_or_404(
            FamilyMembership.objects.select_related("circle", "circle__owner"),
            id=membership_id,
        )
        serializer = ShareBackSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        try:
            reciprocal = enable_share_back(
                incoming_membership=membership,
                user=request.user,
                preset=serializer.validated_data.get("preset", "full_family"),
                permissions=serializer.validated_data.get("permissions"),
            )
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "reciprocal_membership_id": reciprocal.id,
                "circle_id": reciprocal.circle_id,
                "status": reciprocal.status,
                "is_mutual": True,
            },
            status=status.HTTP_200_OK,
        )


class SharedWithMeAskView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, membership_id: int):
        membership = get_object_or_404(
            FamilyMembership.objects.select_related("circle", "circle__owner").prefetch_related(
                "permission_grants"
            ),
            id=membership_id,
        )
        serializer = SharedAskSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = ask_shared_health_assistant(
                membership=membership,
                viewer=request.user,
                question=serializer.validated_data["question"],
                history=serializer.validated_data.get("history") or [],
            )
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        return Response(result, status=status.HTTP_200_OK)


class SharedWithMeLeaveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, membership_id: int):
        membership = get_object_or_404(
            FamilyMembership.objects.select_related("circle"),
            id=membership_id,
        )
        try:
            leave_shared_circle(membership, request.user)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"detail": "You have left this care circle."}, status=status.HTTP_200_OK)


class FamilyCircleViewSet(ModelViewSet):
    serializer_class = FamilyCircleSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        return FamilyCircle.objects.filter(owner=self.request.user, is_active=True).prefetch_related(
            "memberships",
            "memberships__permission_grants",
            "memberships__invitation",
        )

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        circle = self.get_object()
        archive_circle(circle, request.user)
        return Response({"detail": "Care circle archived."}, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def invite(self, request, pk=None):
        circle = self.get_object()
        serializer = InviteMemberSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            invitation = invite_member(circle, request.user, serializer.validated_data)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(FamilyInvitationSerializer(invitation).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="members/(?P<membership_id>[^/.]+)/resend")
    def resend_member_invite(self, request, pk=None, membership_id=None):
        circle = self.get_object()
        membership = get_object_or_404(FamilyMembership, circle=circle, id=membership_id)
        try:
            invitation = resend_invitation(membership, request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(FamilyInvitationSerializer(invitation).data, status=status.HTTP_200_OK)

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

    @action(detail=True, methods=["post"], url_path="members/(?P<membership_id>[^/.]+)/apply-preset")
    def apply_preset(self, request, pk=None, membership_id=None):
        circle = self.get_object()
        membership = get_object_or_404(FamilyMembership, circle=circle, id=membership_id)
        serializer = PermissionPresetSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            grants = apply_permission_preset(
                membership=membership,
                actor=request.user,
                preset=serializer.validated_data["preset"],
                expires_in_days=serializer.validated_data.get("expires_in_days"),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PermissionGrantSerializer(grants, many=True).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"], url_path="members/(?P<membership_id>[^/.]+)/revoke")
    def revoke_member(self, request, pk=None, membership_id=None):
        circle = self.get_object()
        membership = get_object_or_404(FamilyMembership, circle=circle, id=membership_id)
        revoke_membership(membership, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=["get"])
    def audit(self, request, pk=None):
        circle = self.get_object()
        category = request.query_params.get("category", "all")
        events = get_circle_audit_events(circle, category)
        return Response(FamilyAccessAuditSerializer(events, many=True).data)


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
        if self.action in {"partial_update", "update"}:
            return EmergencyShareUpdateSerializer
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
            keep_synced=serializer.validated_data.get("keep_synced", True),
        )
        return Response(EmergencyProfileShareSerializer(share).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        share = self.get_object()
        serializer = EmergencyShareUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        fields: list[str] = []
        if "label" in serializer.validated_data:
            new_label = (serializer.validated_data["label"] or "").strip()[:180]
            if new_label:
                share.label = new_label
                fields.append("label")
        if "keep_synced" in serializer.validated_data:
            share.keep_synced = bool(serializer.validated_data["keep_synced"])
            fields.append("keep_synced")
        if fields:
            share.save(update_fields=fields)
        return Response(EmergencyProfileShareSerializer(share).data)

    @action(detail=True, methods=["post"])
    def refresh(self, request, token=None):
        share = self.get_object()
        refreshed = refresh_emergency_share(share)
        return Response(EmergencyProfileShareSerializer(refreshed).data)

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
