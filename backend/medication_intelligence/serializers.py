from rest_framework import serializers

from documents.models import MedicalDocument

from .models import (
    Medication,
    MedicationSchedule,
    MedicationWarning,
    PrescriptionAnalysis,
)


class MedicationScheduleSerializer(serializers.ModelSerializer):
    class Meta:
        model = MedicationSchedule
        fields = [
            "id",
            "dosage",
            "frequency",
            "timing",
            "start_date",
            "end_date",
            "reminder_status",
            "notification_plan",
            "instructions",
        ]
        read_only_fields = fields


class MedicationWarningSerializer(serializers.ModelSerializer):
    medication_name = serializers.CharField(source="medication.brand_name", read_only=True)

    class Meta:
        model = MedicationWarning
        fields = [
            "id",
            "medication",
            "medication_name",
            "warning_type",
            "severity",
            "title",
            "message",
            "action_prompt",
            "created_at",
        ]
        read_only_fields = fields


class MedicationSerializer(serializers.ModelSerializer):
    schedules = MedicationScheduleSerializer(many=True, read_only=True)
    warnings = MedicationWarningSerializer(many=True, read_only=True)
    user_status = serializers.SerializerMethodField()
    user_reason = serializers.SerializerMethodField()

    class Meta:
        model = Medication
        fields = [
            "id",
            "brand_name",
            "active_ingredient",
            "strength",
            "route",
            "purpose",
            "usage_guidance",
            "side_effects",
            "food_warnings",
            "alcohol_warning",
            "driving_warning",
            "pregnancy_breastfeeding_note",
            "duplicate_key",
            "sort_order",
            "user_status",
            "user_reason",
            "schedules",
            "warnings",
        ]
        read_only_fields = fields

    def get_user_status(self, obj):
        schedule = obj.schedules.first()
        if not schedule:
            return "planned"
        plan = schedule.notification_plan or {}
        return plan.get("user_status") or schedule.reminder_status

    def get_user_reason(self, obj):
        schedule = obj.schedules.first()
        if not schedule:
            return ""
        return (schedule.notification_plan or {}).get("user_reason", "")


class PrescriptionAnalysisSerializer(serializers.ModelSerializer):
    medications = MedicationSerializer(many=True, read_only=True)
    medication_warnings = MedicationWarningSerializer(many=True, read_only=True)
    document_title = serializers.CharField(source="document.title", read_only=True)
    user_lifecycle = serializers.SerializerMethodField()
    effective_status = serializers.SerializerMethodField()
    mismatch_flags = serializers.SerializerMethodField()

    class Meta:
        model = PrescriptionAnalysis
        fields = [
            "id",
            "document",
            "document_title",
            "status",
            "prescribed_by",
            "prescription_date",
            "expiry_date",
            "is_expired",
            "user_lifecycle",
            "effective_status",
            "mismatch_flags",
            "summary",
            "warnings",
            "safety_review_required",
            "safety_review_notes",
            "model_name",
            "prompt_version",
            "source_document_reference",
            "analysis_payload",
            "failure_reason",
            "completed_at",
            "created_at",
            "updated_at",
            "medications",
            "medication_warnings",
        ]
        read_only_fields = fields

    def get_user_lifecycle(self, obj):
        return (obj.analysis_payload or {}).get("user_lifecycle") or None

    def get_effective_status(self, obj):
        lifecycle = (obj.analysis_payload or {}).get("user_lifecycle") or {}
        if lifecycle.get("status"):
            return lifecycle["status"]
        return "expired" if obj.is_expired else "active"

    def get_mismatch_flags(self, obj):
        flags = []
        lifecycle = (obj.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = lifecycle.get("status")
        if obj.is_expired and user_status in {"active", "ongoing_renewed"}:
            flags.append("taking_expired_rx")
        reason = (lifecycle.get("reason") or "").lower()
        if user_status == "stopped" and "side effect" in reason:
            flags.append("stopped_for_side_effect")
        return flags


class PrescriptionAnalysisCreateSerializer(serializers.Serializer):
    document_id = serializers.IntegerField()

    def validate_document_id(self, value):
        request = self.context["request"]
        try:
            document = MedicalDocument.objects.get(
                id=value,
                owner=request.user,
                is_deleted=False,
            )
        except MedicalDocument.DoesNotExist as exc:
            raise serializers.ValidationError("Document not found.") from exc

        if document.document_type != MedicalDocument.DocumentType.PRESCRIPTION:
            raise serializers.ValidationError("Only prescription documents can be analyzed here.")

        self.context["document"] = document
        return value

    def create(self, validated_data):
        from .services import run_prescription_analysis

        return run_prescription_analysis(
            document=self.context["document"],
            owner=self.context["request"].user,
        )
