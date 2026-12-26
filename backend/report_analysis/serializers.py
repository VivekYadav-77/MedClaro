from datetime import date

from django.utils import timezone
from rest_framework import serializers

from documents.models import MedicalDocument

from .models import BiomarkerResult, ReportAnalysis


def compute_report_freshness(analysis: ReportAnalysis) -> str:
    ref_date = analysis.document.source_date or (
        analysis.completed_at.date() if analysis.completed_at else analysis.created_at.date()
    )
    if not ref_date:
        return "unknown"
    age_days = (timezone.now().date() - ref_date).days
    if age_days < 90:
        return "current"
    if age_days <= 180:
        return "recheck_due"
    return "historical"


class BiomarkerResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = BiomarkerResult
        fields = [
            "id",
            "name",
            "code",
            "value",
            "unit",
            "normal_range",
            "status",
            "severity",
            "summary",
            "explanations",
            "recommendations",
            "sort_order",
        ]
        read_only_fields = fields


class ReportAnalysisSerializer(serializers.ModelSerializer):
    biomarkers = BiomarkerResultSerializer(many=True, read_only=True)
    document_title = serializers.CharField(source="document.title", read_only=True)
    source_date = serializers.DateField(source="document.source_date", read_only=True)
    system_freshness = serializers.SerializerMethodField()
    user_lifecycle = serializers.SerializerMethodField()
    effective_status = serializers.SerializerMethodField()

    class Meta:
        model = ReportAnalysis
        fields = [
            "id",
            "document",
            "document_title",
            "source_date",
            "status",
            "system_freshness",
            "user_lifecycle",
            "effective_status",
            "health_score",
            "health_status",
            "key_findings",
            "food_guidance",
            "lifestyle_guidance",
            "doctor_prompts",
            "disclaimer",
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
            "biomarkers",
        ]
        read_only_fields = fields

    def get_system_freshness(self, obj):
        return compute_report_freshness(obj)

    def get_user_lifecycle(self, obj):
        payload = obj.analysis_payload or {}
        return payload.get("user_lifecycle") or None

    def get_effective_status(self, obj):
        lifecycle = (obj.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = lifecycle.get("status")
        if user_status in {"superseded", "archived"}:
            return user_status
        return compute_report_freshness(obj)


class ReportAnalysisCreateSerializer(serializers.Serializer):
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

        if document.document_type != MedicalDocument.DocumentType.LAB_REPORT:
            raise serializers.ValidationError("Only lab report documents can be analyzed here.")

        self.context["document"] = document
        return value

    def create(self, validated_data):
        from .services import run_report_analysis

        return run_report_analysis(
            document=self.context["document"],
            owner=self.context["request"].user,
        )
