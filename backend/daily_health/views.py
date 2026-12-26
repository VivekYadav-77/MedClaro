from rest_framework import status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet

from .models import JournalEntry, LifestylePlan, SymptomLog
from .serializers import (
    JournalEntrySerializer,
    LifestylePlanCreateSerializer,
    LifestylePlanSerializer,
    SymptomLogSerializer,
)
from .services import compute_weekly_progress, search_journal, update_symptom_status


VALID_SYMPTOM_STATES = {"ongoing", "improving", "worsening", "severe", "resolved"}


class SymptomLogViewSet(ModelViewSet):
    serializer_class = SymptomLogSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return SymptomLog.objects.filter(owner=self.request.user)

    @action(detail=True, methods=["post"], url_path="status-update")
    def status_update(self, request, pk=None):
        symptom_log = self.get_object()
        state = str(request.data.get("state", "")).strip().lower()
        note = str(request.data.get("note", "")).strip()
        if state not in VALID_SYMPTOM_STATES:
            return Response(
                {"detail": f"Invalid state. Choose one of: {', '.join(sorted(VALID_SYMPTOM_STATES))}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        updated = update_symptom_status(symptom_log, state, note)
        return Response(SymptomLogSerializer(updated).data, status=status.HTTP_200_OK)


class JournalEntryViewSet(ModelViewSet):
    serializer_class = JournalEntrySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        query = self.request.query_params.get("q", "")
        return search_journal(self.request.user, query)


class LifestylePlanViewSet(ModelViewSet):
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "post", "head", "options"]

    def get_queryset(self):
        return LifestylePlan.objects.filter(owner=self.request.user)

    def get_serializer_class(self):
        if self.action == "create":
            return LifestylePlanCreateSerializer
        return LifestylePlanSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        return Response(LifestylePlanSerializer(plan).data, status=201)


class WeeklyProgressView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(compute_weekly_progress(request.user), status=status.HTTP_200_OK)
