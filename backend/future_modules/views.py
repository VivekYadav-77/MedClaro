from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.generics import ListCreateAPIView, RetrieveUpdateDestroyAPIView
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from health_trends.models import TimelineEvent

from .models import (
    Appointment,
    ChildGrowthMeasurement,
    ChildGrowthProfile,
    EcosystemAuditEvent,
    HealthEducationContent,
    InsurancePolicy,
    PartnerConnection,
    SecondOpinionRequest,
    UserEducationState,
    VaccinationRecord,
    WearableDailySummary,
    WearableIntegrationPlan,
    WomensHealthRecord,
)
from .serializers import (
    AppointmentSerializer,
    ChildGrowthMeasurementSerializer,
    ChildGrowthProfileSerializer,
    EcosystemAuditEventSerializer,
    FutureModuleRoadmapSerializer,
    InsurancePolicySerializer,
    PartnerConnectionSerializer,
    PartnerIntegrationBoundarySerializer,
    SecondOpinionRequestSerializer,
    VaccinationRecordSerializer,
    WearableDailySummarySerializer,
    WearableIntegrationPlanSerializer,
    WomensHealthRecordSerializer,
)
from .services import (
    audit_ecosystem,
    build_ecosystem_strategy,
    build_live_ecosystem_status,
    build_preventive_overview,
    build_wearable_metric_plan,
    delete_timeline_entry,
    ensure_integration_boundaries,
    ensure_roadmap,
    get_personalized_education,
    import_wearable_csv,
    sync_timeline_entry,
    sync_vaccination_timeline,
    vaccination_reminder_rules,
)


class EcosystemStrategyView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        return Response(build_ecosystem_strategy(request.user))


class EcosystemStatusView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        return Response(build_live_ecosystem_status(request.user))


class RoadmapView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        records = ensure_roadmap(request.user)
        return Response(FutureModuleRoadmapSerializer(records, many=True).data)


class PreventiveOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(build_preventive_overview(request.user))


class VaccinationRecordListCreateView(ListCreateAPIView):
    serializer_class = VaccinationRecordSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return VaccinationRecord.objects.filter(owner=self.request.user).select_related("child")


class VaccinationRecordDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = VaccinationRecordSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return VaccinationRecord.objects.filter(owner=self.request.user).select_related("child")

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="vaccination_record", source_id=instance.id)
        audit_ecosystem(self.request.user, "vaccination", "deleted", f"Deleted vaccine: {instance.vaccine_name}")
        instance.delete()


class VaccinationMarkCompletedView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        record = get_object_or_404(VaccinationRecord, owner=request.user, pk=pk)
        record.status = VaccinationRecord.Status.COMPLETED
        record.administered_on = request.data.get("administered_on") or timezone.localdate()
        record.completed_at = timezone.now()
        record.reminder_rules = vaccination_reminder_rules(record)
        record.save()
        sync_vaccination_timeline(record)
        audit_ecosystem(request.user, "vaccination", "completed", f"Marked completed: {record.vaccine_name}")
        return Response(VaccinationRecordSerializer(record, context={"request": request}).data)


class WomensHealthRecordListCreateView(ListCreateAPIView):
    serializer_class = WomensHealthRecordSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WomensHealthRecord.objects.filter(owner=self.request.user)


class WomensHealthRecordDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = WomensHealthRecordSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WomensHealthRecord.objects.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="womens_health_record", source_id=instance.id)
        instance.delete()


class ChildGrowthProfileListCreateView(ListCreateAPIView):
    serializer_class = ChildGrowthProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return ChildGrowthProfile.objects.filter(owner=self.request.user).prefetch_related("measurements", "vaccinations")


class ChildGrowthProfileDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = ChildGrowthProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return ChildGrowthProfile.objects.filter(owner=self.request.user).prefetch_related("measurements", "vaccinations")

    def perform_destroy(self, instance):
        for mid in instance.measurements.values_list("id", flat=True):
            delete_timeline_entry(self.request.user, source_type="child_growth_measurement", source_id=mid)
        audit_ecosystem(self.request.user, "child_growth", "deleted", f"Deleted child profile: {instance.child_name}")
        instance.delete()


class ChildGrowthMeasurementListCreateView(ListCreateAPIView):
    serializer_class = ChildGrowthMeasurementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return ChildGrowthMeasurement.objects.filter(child__owner=self.request.user, child_id=self.kwargs["child_id"])

    def perform_create(self, serializer):
        child = get_object_or_404(ChildGrowthProfile, owner=self.request.user, id=self.kwargs["child_id"])
        measurement = serializer.save(
            child=child,
            doctor_prompts=[
                "Discuss growth changes with a pediatrician using age, height, weight, and symptoms together."
            ],
        )
        parts = []
        if measurement.height_cm is not None:
            parts.append(f"{measurement.height_cm} cm")
        if measurement.weight_kg is not None:
            parts.append(f"{measurement.weight_kg} kg")
        sync_timeline_entry(
            self.request.user,
            source_type="child_growth_measurement",
            source_id=measurement.id,
            event_type=TimelineEvent.EventType.CHILD_GROWTH,
            title=f"Growth check: {child.child_name}",
            summary=", ".join(parts) or "Pediatric growth measurement logged.",
            event_date=measurement.measured_on,
            tags=["child_growth", child.child_name.lower()[:32]],
            metadata={"child_id": child.id},
        )


class ChildGrowthMeasurementDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = ChildGrowthMeasurementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return ChildGrowthMeasurement.objects.filter(
            child__owner=self.request.user,
            child_id=self.kwargs["child_id"],
        )

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="child_growth_measurement", source_id=instance.id)
        instance.delete()


class InsurancePolicyListCreateView(ListCreateAPIView):
    serializer_class = InsurancePolicySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return InsurancePolicy.objects.filter(owner=self.request.user)


class InsurancePolicyDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = InsurancePolicySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return InsurancePolicy.objects.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="insurance_policy", source_id=instance.id)
        audit_ecosystem(self.request.user, "insurance", "deleted", f"Deleted policy: {instance.provider_name}")
        instance.delete()


class SecondOpinionRequestListCreateView(ListCreateAPIView):
    serializer_class = SecondOpinionRequestSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return SecondOpinionRequest.objects.filter(owner=self.request.user)


class SecondOpinionRequestDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = SecondOpinionRequestSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return SecondOpinionRequest.objects.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="second_opinion", source_id=instance.id)
        instance.delete()


class AppointmentListCreateView(ListCreateAPIView):
    serializer_class = AppointmentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Appointment.objects.filter(owner=self.request.user)


class AppointmentDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = AppointmentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Appointment.objects.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="appointment", source_id=instance.id)
        audit_ecosystem(self.request.user, "appointments", "deleted", f"Deleted appointment: {instance.title}")
        instance.delete()


class HealthEducationLibraryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        query = request.query_params.get("q", "")
        content_type = request.query_params.get("type", "")
        only_recommended = request.query_params.get("recommended", "").lower() in {"1", "true", "yes"}
        data = get_personalized_education(
            request.user,
            query=query,
            content_type=content_type,
            only_recommended=only_recommended,
        )
        return Response(data)


class HealthEducationStateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk: int):
        content = get_object_or_404(HealthEducationContent, pk=pk)
        state, _created = UserEducationState.objects.get_or_create(
            owner=request.user,
            content=content,
        )
        if "is_saved" in request.data:
            state.is_saved = bool(request.data["is_saved"])
        if "is_read" in request.data:
            state.is_read = bool(request.data["is_read"])
        state.save()
        return Response(
            {
                "content_id": content.id,
                "is_saved": state.is_saved,
                "is_read": state.is_read,
            }
        )


class WearableIntegrationPlanListCreateView(ListCreateAPIView):
    serializer_class = WearableIntegrationPlanSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WearableIntegrationPlan.objects.filter(owner=self.request.user)


class WearableIntegrationPlanDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = WearableIntegrationPlanSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WearableIntegrationPlan.objects.filter(owner=self.request.user)


class WearableDailySummaryListCreateView(ListCreateAPIView):
    serializer_class = WearableDailySummarySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WearableDailySummary.objects.filter(owner=self.request.user).order_by("-recorded_on")


class WearableDailySummaryDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = WearableDailySummarySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return WearableDailySummary.objects.filter(owner=self.request.user)

    def perform_destroy(self, instance):
        delete_timeline_entry(self.request.user, source_type="wearable_summary", source_id=instance.id)
        instance.delete()


class WearableCsvImportView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        csv_text = ""
        if "file" in request.FILES:
            uploaded = request.FILES["file"]
            try:
                csv_text = uploaded.read().decode("utf-8-sig")
            except UnicodeDecodeError:
                return Response({"detail": "CSV file must be UTF-8 text."}, status=status.HTTP_400_BAD_REQUEST)
        elif isinstance(request.data.get("csv_text"), str):
            csv_text = request.data["csv_text"]

        if not csv_text.strip():
            return Response({"detail": "Provide a CSV file or csv_text content."}, status=status.HTTP_400_BAD_REQUEST)

        plan = None
        plan_id = request.data.get("plan_id")
        if plan_id:
            plan = get_object_or_404(WearableIntegrationPlan, owner=request.user, pk=plan_id)

        try:
            result = import_wearable_csv(request.user, csv_text, plan=plan)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result, status=status.HTTP_200_OK)


class WearableStrategyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(build_wearable_metric_plan(request.user))


class IntegrationBoundaryView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, _request):
        records = ensure_integration_boundaries()
        return Response(PartnerIntegrationBoundarySerializer(records, many=True).data)


class PartnerConnectionListCreateView(ListCreateAPIView):
    serializer_class = PartnerConnectionSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return PartnerConnection.objects.all()


class PartnerConnectionDetailView(RetrieveUpdateDestroyAPIView):
    serializer_class = PartnerConnectionSerializer
    permission_classes = [IsAdminUser]

    def get_queryset(self):
        return PartnerConnection.objects.all()

    def perform_destroy(self, instance):
        audit_ecosystem(
            self.request.user,
            f"partner_{instance.partner_type}",
            "deleted",
            f"Removed partner connection: {instance.provider_name}",
        )
        instance.delete()


class EcosystemAuditEventListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = EcosystemAuditEvent.objects.filter(owner=request.user)
        if not request.user.is_staff:
            qs = qs.exclude(module__startswith="partner_")
        events = qs[:40]
        return Response(EcosystemAuditEventSerializer(events, many=True).data)
