from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from ai_services.gemini_client import GeminiServiceError

from .models import ReportAnalysis
from .serializers import ReportAnalysisCreateSerializer, ReportAnalysisSerializer


VALID_REPORT_LIFECYCLE = {"current", "superseded", "archived"}


class ReportAnalysisViewSet(ModelViewSet):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return (
            ReportAnalysis.objects.filter(owner=self.request.user)
            .select_related("document")
            .prefetch_related("biomarkers")
        )

    def get_serializer_class(self):
        if self.action == "create":
            return ReportAnalysisCreateSerializer
        return ReportAnalysisSerializer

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
            ReportAnalysisSerializer(analysis, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["get"])
    def status(self, request, pk=None):
        analysis = self.get_object()
        return Response(
            {
                "id": analysis.id,
                "status": analysis.status,
                "health_status": analysis.health_status,
                "health_score": analysis.health_score,
                "safety_review_required": analysis.safety_review_required,
                "updated_at": analysis.updated_at,
            }
        )

    @action(detail=True, methods=["post"], url_path="lifecycle")
    def lifecycle(self, request, pk=None):
        analysis = self.get_object()
        new_status = str(request.data.get("status", "")).strip().lower()
        reason = str(request.data.get("reason", "")).strip()[:200]
        if new_status not in VALID_REPORT_LIFECYCLE:
            return Response(
                {"detail": f"Invalid status. Choose one of: {', '.join(sorted(VALID_REPORT_LIFECYCLE))}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payload = dict(analysis.analysis_payload or {})
        payload["user_lifecycle"] = {
            "status": new_status,
            "reason": reason,
            "updated_at": timezone.now().isoformat(),
        }
        analysis.analysis_payload = payload
        analysis.save(update_fields=["analysis_payload", "updated_at"])
        return Response(
            ReportAnalysisSerializer(analysis, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )
