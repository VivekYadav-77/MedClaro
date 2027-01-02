from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.generics import ListCreateAPIView, RetrieveUpdateDestroyAPIView
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from ai_services.gemini_config import GEMINI_MODULES
from documents.models import MedicalDocument
from family_care.models import EmergencyProfileShare, FamilyCircle
from future_modules.models import (
    Appointment,
    ChildGrowthProfile,
    EcosystemAuditEvent,
    HealthEducationContent,
    InsurancePolicy,
    PartnerConnection,
    PartnerIntegrationBoundary,
    SecondOpinionRequest,
    VaccinationRecord,
    WearableDailySummary,
    WomensHealthRecord,
)
from future_modules.services import (
    ROADMAP_BLUEPRINT,
    ensure_integration_boundaries,
    ensure_roadmap,
)
from medication_intelligence.models import PrescriptionAnalysis
from report_analysis.models import ReportAnalysis

from .models import AdminAuditLog, record_admin_action
from .serializers import (
    AdminEducationSerializer,
    AdminPartnerBoundarySerializer,
    AdminPartnerConnectionSerializer,
    AdminUserListSerializer,
    AdminUserUpdateSerializer,
)


User = get_user_model()
FUTURE_SCOPE_KEYS = {"hospitals", "pharmacy"}


class AdminOverviewView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        now = timezone.now()
        seven_days_ago = now - timedelta(days=7)
        thirty_days_ago = now - timedelta(days=30)

        doc_breakdown = list(
            MedicalDocument.objects.filter(is_deleted=False)
            .values("document_type")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        recent_users = list(
            User.objects.order_by("-date_joined").values(
                "id", "username", "email", "first_name", "last_name", "is_active", "is_staff", "date_joined"
            )[:8]
        )
        recent_admin_logs = [
            {
                "id": log.id,
                "actor": log.actor.username if log.actor else "system",
                "action": log.action,
                "target_type": log.target_type,
                "summary": log.summary,
                "created_at": log.created_at.isoformat(),
            }
            for log in AdminAuditLog.objects.select_related("actor")[:8]
        ]

        return Response(
            {
                "users": {
                    "total": User.objects.count(),
                    "active_accounts": User.objects.filter(is_active=True).count(),
                    "active_7d": User.objects.filter(last_login__gte=seven_days_ago).count(),
                    "active_30d": User.objects.filter(last_login__gte=thirty_days_ago).count(),
                    "staff_count": User.objects.filter(is_staff=True).count(),
                    "new_7d": User.objects.filter(date_joined__gte=seven_days_ago).count(),
                },
                "platform": {
                    "documents_total": MedicalDocument.objects.filter(is_deleted=False).count(),
                    "documents_by_type": doc_breakdown,
                    "report_analyses_completed": ReportAnalysis.objects.filter(
                        status=ReportAnalysis.ProcessingStatus.COMPLETED
                    ).count(),
                    "prescription_analyses_completed": PrescriptionAnalysis.objects.filter(
                        status=PrescriptionAnalysis.ProcessingStatus.COMPLETED
                    ).count(),
                    "family_circles_active": FamilyCircle.objects.filter(is_active=True).count(),
                    "emergency_shares_active": EmergencyProfileShare.objects.filter(
                        is_active=True,
                        expires_at__gt=now,
                    ).count(),
                },
                "care_modules": {
                    "vaccinations": VaccinationRecord.objects.count(),
                    "appointments": Appointment.objects.count(),
                    "insurance_policies": InsurancePolicy.objects.count(),
                    "second_opinions": SecondOpinionRequest.objects.count(),
                    "womens_health_records": WomensHealthRecord.objects.count(),
                    "child_profiles": ChildGrowthProfile.objects.count(),
                    "wearable_summaries": WearableDailySummary.objects.count(),
                    "education_articles": HealthEducationContent.objects.count(),
                },
                "future_scope": {
                    "hidden_modules": ["hospitals", "pharmacy"],
                    "partner_boundaries": PartnerIntegrationBoundary.objects.count(),
                    "partner_records": PartnerConnection.objects.count(),
                },
                "recent_users": recent_users,
                "recent_admin_logs": recent_admin_logs,
            }
        )


class AdminUsersListView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        q = request.query_params.get("q", "").strip()
        role = request.query_params.get("role", "").strip().lower()
        status_filter = request.query_params.get("status", "").strip().lower()

        qs = User.objects.select_related("health_profile").annotate(
            document_count=Count("medical_documents", filter=Q(medical_documents__is_deleted=False))
        )
        if q:
            qs = qs.filter(
                Q(username__icontains=q)
                | Q(email__icontains=q)
                | Q(first_name__icontains=q)
                | Q(last_name__icontains=q)
            )
        if role == "staff":
            qs = qs.filter(is_staff=True)
        elif role == "user":
            qs = qs.filter(is_staff=False)
        if status_filter == "active":
            qs = qs.filter(is_active=True)
        elif status_filter == "inactive":
            qs = qs.filter(is_active=False)

        qs = qs.order_by("-date_joined")[:200]
        return Response(AdminUserListSerializer(qs, many=True).data)


class AdminUserDetailView(APIView):
    permission_classes = [IsAdminUser]

    def patch(self, request, pk: int):
        target = get_object_or_404(User, pk=pk)
        serializer = AdminUserUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        changes: list[str] = []
        update_fields: list[str] = []

        if "is_staff" in data and data["is_staff"] != target.is_staff:
            if not request.user.is_superuser:
                return Response(
                    {"detail": "Only a superuser can change admin/staff privileges."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if target.pk == request.user.pk and not data["is_staff"]:
                return Response(
                    {"detail": "You cannot remove your own admin access."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if target.is_superuser and not data["is_staff"]:
                return Response(
                    {"detail": "Cannot remove staff role from a superuser account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            target.is_staff = data["is_staff"]
            update_fields.append("is_staff")
            changes.append(f"staff={target.is_staff}")

        if "is_active" in data and data["is_active"] != target.is_active:
            if target.pk == request.user.pk and not data["is_active"]:
                return Response(
                    {"detail": "You cannot deactivate your own account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if target.is_superuser and not request.user.is_superuser:
                return Response(
                    {"detail": "Only a superuser can modify a superuser account."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            target.is_active = data["is_active"]
            update_fields.append("is_active")
            changes.append(f"active={target.is_active}")

        if update_fields:
            target.save(update_fields=update_fields)
            record_admin_action(
                request.user,
                action="user_updated",
                target_type="user",
                target_id=target.pk,
                summary=f"Updated {target.username}: {', '.join(changes)}.",
                metadata={"changes": changes},
            )

        annotated = (
            User.objects.select_related("health_profile")
            .annotate(document_count=Count("medical_documents", filter=Q(medical_documents__is_deleted=False)))
            .get(pk=target.pk)
        )
        return Response(AdminUserListSerializer(annotated).data)


class AdminFutureScopeView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        boundaries = ensure_integration_boundaries()
        roadmap = ensure_roadmap(request.user)
        partners = PartnerConnection.objects.select_related("owner").all()

        modules = []
        for item in roadmap:
            is_future_scope = item.module_key in FUTURE_SCOPE_KEYS
            modules.append(
                {
                    "module_key": item.module_key,
                    "priority": item.priority,
                    "status": item.status,
                    "visibility": "admin_future_scope" if is_future_scope else "platform_live",
                    "exposed_to_users": not is_future_scope,
                    "user_value": item.user_value,
                    "dependencies": item.dependencies,
                    "profile_connections": item.profile_connections,
                    "timeline_event_types": item.timeline_event_types,
                    "release_notes": item.release_notes,
                }
            )

        # Ensure Hospitals & Pharmacy appear first in the future_scope_partners list
        boundary_order = {"hospital": 0, "pharmacy": 1, "appointment": 2, "insurance": 3}
        sorted_boundaries = sorted(boundaries, key=lambda b: boundary_order.get(b.partner_type, 9))

        return Response(
            {
                "future_scope_notice": "Hospitals and Pharmacy are restricted to admin future-scope planning and are hidden from common users across both UI and API.",
                "boundaries": AdminPartnerBoundarySerializer(sorted_boundaries, many=True).data,
                "partner_connections": AdminPartnerConnectionSerializer(partners, many=True).data,
                "roadmap": modules,
            }
        )


class AdminPartnerBoundaryDetailView(APIView):
    permission_classes = [IsAdminUser]

    def patch(self, request, pk: int):
        boundary = get_object_or_404(PartnerIntegrationBoundary, pk=pk)
        serializer = AdminPartnerBoundarySerializer(boundary, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        record_admin_action(
            request.user,
            action="boundary_updated",
            target_type="partner_boundary",
            target_id=updated.pk,
            summary=f"Updated {updated.partner_type} future-scope boundary (status: {updated.status}).",
        )
        return Response(AdminPartnerBoundarySerializer(updated).data)


class AdminPartnerConnectionListCreateView(ListCreateAPIView):
    serializer_class = AdminPartnerConnectionSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return PartnerConnection.objects.select_related("owner").all()

    def perform_create(self, serializer):
        conn = serializer.save(owner=self.request.user)
        record_admin_action(
            self.request.user,
            action="partner_created",
            target_type="partner_connection",
            target_id=conn.pk,
            summary=f"Added {conn.partner_type} partner planning record: {conn.provider_name}.",
        )


class AdminPartnerConnectionDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = AdminPartnerConnectionSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return PartnerConnection.objects.select_related("owner").all()

    def perform_update(self, serializer):
        conn = serializer.save()
        record_admin_action(
            self.request.user,
            action="partner_updated",
            target_type="partner_connection",
            target_id=conn.pk,
            summary=f"Updated {conn.partner_type} partner {conn.provider_name} (status: {conn.status}).",
        )

    def perform_destroy(self, instance):
        record_admin_action(
            self.request.user,
            action="partner_deleted",
            target_type="partner_connection",
            target_id=instance.pk,
            summary=f"Removed {instance.partner_type} partner planning record: {instance.provider_name}.",
        )
        instance.delete()


class AdminEducationListCreateView(ListCreateAPIView):
    serializer_class = AdminEducationSerializer
    permission_classes = [IsAdminUser]
    queryset = HealthEducationContent.objects.all()

    def perform_create(self, serializer):
        item = serializer.save()
        record_admin_action(
            self.request.user,
            action="education_created",
            target_type="education",
            target_id=item.pk,
            summary=f"Created education article: {item.title}.",
        )


class AdminEducationDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = AdminEducationSerializer
    permission_classes = [IsAdminUser]
    queryset = HealthEducationContent.objects.all()

    def perform_update(self, serializer):
        item = serializer.save()
        record_admin_action(
            self.request.user,
            action="education_updated",
            target_type="education",
            target_id=item.pk,
            summary=f"Updated education article: {item.title} ({item.medical_review_status}).",
        )

    def perform_destroy(self, instance):
        record_admin_action(
            self.request.user,
            action="education_deleted",
            target_type="education",
            target_id=instance.pk,
            summary=f"Deleted education article: {instance.title}.",
        )
        instance.delete()


class AdminSystemHealthView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, _request):
        db_status = "ok"
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception:
            db_status = "error"

        media_root = Path(settings.MEDIA_ROOT)
        media_files = 0
        media_bytes = 0
        if media_root.exists():
            try:
                for p in media_root.rglob("*"):
                    if p.is_file():
                        media_files += 1
                        media_bytes += p.stat().st_size
            except OSError:
                pass

        # Boolean readiness ONLY — NEVER expose secret API key values.
        gemini_modules = [
            {
                "module": cfg.module,
                "model": cfg.model,
                "configured": bool(cfg.api_key),
                "env_var": cfg.api_key_env,
            }
            for cfg in GEMINI_MODULES.values()
        ]

        return Response(
            {
                "database": {"status": db_status, "engine": settings.DATABASES["default"]["ENGINE"].split(".")[-1]},
                "security": {
                    "debug": bool(settings.DEBUG),
                    "django_default_admin_disabled": True,
                    "allowed_hosts_count": len(settings.ALLOWED_HOSTS),
                    "cors_origins_count": len(settings.CORS_ALLOWED_ORIGINS),
                    "secure_ssl_redirect": bool(settings.SECURE_SSL_REDIRECT),
                    "session_cookie_secure": bool(settings.SESSION_COOKIE_SECURE),
                    "csrf_cookie_secure": bool(settings.CSRF_COOKIE_SECURE),
                    "hsts_seconds": settings.SECURE_HSTS_SECONDS,
                },
                "storage": {
                    "media_root_exists": media_root.exists(),
                    "file_count": media_files,
                    "total_bytes": media_bytes,
                },
                "gemini_modules": gemini_modules,
                "blueprint_module_count": len(ROADMAP_BLUEPRINT),
            }
        )


class AdminAuditLogsView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        source = request.query_params.get("source", "all").strip().lower()
        q = request.query_params.get("q", "").strip().lower()

        entries: list[dict] = []
        if source in {"all", "admin"}:
            for log in AdminAuditLog.objects.select_related("actor")[:60]:
                row = {
                    "id": f"admin-{log.id}",
                    "source": "admin",
                    "actor": log.actor.username if log.actor else "system",
                    "module": log.target_type,
                    "action": log.action,
                    "summary": log.summary,
                    "created_at": log.created_at.isoformat(),
                }
                if not q or q in f"{row['actor']} {row['module']} {row['action']} {row['summary']}".lower():
                    entries.append(row)

        if source in {"all", "ecosystem"}:
            for ev in EcosystemAuditEvent.objects.select_related("owner")[:60]:
                row = {
                    "id": f"eco-{ev.id}",
                    "source": "ecosystem",
                    "actor": ev.owner.username if ev.owner else "system",
                    "module": ev.module,
                    "action": ev.action,
                    "summary": ev.summary,
                    "created_at": ev.created_at.isoformat(),
                }
                if not q or q in f"{row['actor']} {row['module']} {row['action']} {row['summary']}".lower():
                    entries.append(row)

        entries.sort(key=lambda item: item["created_at"], reverse=True)
        return Response(entries[:100])
