from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from ai_services.gemini_client import GeminiServiceError

from .models import Medication, MedicationSchedule, PrescriptionAnalysis
from .serializers import (
    MedicationSerializer,
    PrescriptionAnalysisCreateSerializer,
    PrescriptionAnalysisSerializer,
)


RX_LIFECYCLE_TO_REMINDER = {
    "active": MedicationSchedule.ReminderStatus.ACTIVE,
    "ongoing_renewed": MedicationSchedule.ReminderStatus.ACTIVE,
    "paused": MedicationSchedule.ReminderStatus.PAUSED,
    "completed": MedicationSchedule.ReminderStatus.COMPLETED,
    "stopped": MedicationSchedule.ReminderStatus.COMPLETED,
}

MED_STATUS_TO_REMINDER = {
    "active": MedicationSchedule.ReminderStatus.ACTIVE,
    "paused": MedicationSchedule.ReminderStatus.PAUSED,
    "completed": MedicationSchedule.ReminderStatus.COMPLETED,
    "stopped": MedicationSchedule.ReminderStatus.COMPLETED,
}


class PrescriptionAnalysisViewSet(ModelViewSet):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return (
            PrescriptionAnalysis.objects.filter(owner=self.request.user)
            .select_related("document")
            .prefetch_related(
                "medications",
                "medications__schedules",
                "medications__warnings",
                "medication_warnings",
            )
        )

    def get_serializer_class(self):
        if self.action == "create":
            return PrescriptionAnalysisCreateSerializer
        return PrescriptionAnalysisSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            analysis = serializer.save()
        except GeminiServiceError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(
            PrescriptionAnalysisSerializer(analysis, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"])
    def status(self, request, pk=None):
        analysis = self.get_object()
        return Response(
            {
                "id": analysis.id,
                "status": analysis.status,
                "medication_count": analysis.medications.count(),
                "warning_count": analysis.medication_warnings.count(),
                "safety_review_required": analysis.safety_review_required,
                "is_expired": analysis.is_expired,
                "updated_at": analysis.updated_at,
            }
        )

    @action(detail=True, methods=["post"], url_path="lifecycle")
    def lifecycle(self, request, pk=None):
        analysis = self.get_object()
        new_status = str(request.data.get("status", "")).strip().lower()
        reason = str(request.data.get("reason", "")).strip()[:200]
        if new_status not in RX_LIFECYCLE_TO_REMINDER:
            return Response(
                {
                    "detail": (
                        "Invalid status. Choose one of: "
                        f"{', '.join(sorted(RX_LIFECYCLE_TO_REMINDER))}."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        now_iso = timezone.now().isoformat()
        payload = dict(analysis.analysis_payload or {})
        payload["user_lifecycle"] = {
            "status": new_status,
            "reason": reason,
            "updated_at": now_iso,
        }
        analysis.analysis_payload = payload
        analysis.save(update_fields=["analysis_payload", "updated_at"])

        mapped_reminder = RX_LIFECYCLE_TO_REMINDER[new_status]
        for schedule in MedicationSchedule.objects.filter(medication__analysis=analysis):
            plan = dict(schedule.notification_plan or {})
            plan["user_status"] = new_status
            plan["user_reason"] = reason
            plan["status_updated_at"] = now_iso
            schedule.reminder_status = mapped_reminder
            schedule.notification_plan = plan
            schedule.save(update_fields=["reminder_status", "notification_plan"])

        analysis.refresh_from_db()
        return Response(
            PrescriptionAnalysisSerializer(analysis, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class MedicationViewSet(ReadOnlyModelViewSet):
    serializer_class = MedicationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Medication.objects.filter(owner=self.request.user)
            .select_related("analysis", "analysis__document")
            .prefetch_related("schedules", "warnings")
        )

    @action(detail=True, methods=["post"], url_path="status")
    def update_status(self, request, pk=None):
        medication = self.get_object()
        new_status = str(request.data.get("status", "")).strip().lower()
        reason = str(request.data.get("reason", "")).strip()[:200]
        if new_status not in MED_STATUS_TO_REMINDER:
            return Response(
                {
                    "detail": (
                        "Invalid status. Choose one of: "
                        f"{', '.join(sorted(MED_STATUS_TO_REMINDER))}."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        now_iso = timezone.now().isoformat()
        mapped_reminder = MED_STATUS_TO_REMINDER[new_status]
        for schedule in medication.schedules.all():
            plan = dict(schedule.notification_plan or {})
            plan["user_status"] = new_status
            plan["user_reason"] = reason
            plan["status_updated_at"] = now_iso
            schedule.reminder_status = mapped_reminder
            schedule.notification_plan = plan
            schedule.save(update_fields=["reminder_status", "notification_plan"])

        medication.refresh_from_db()
        return Response(
            MedicationSerializer(medication, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )
