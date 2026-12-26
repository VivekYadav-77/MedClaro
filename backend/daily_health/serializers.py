import re

from django.utils import timezone
from rest_framework import serializers

from .models import JournalEntry, LifestylePlan, SymptomLog
from .services import (
    apply_symptom_safety,
    compute_plan_freshness,
    generate_lifestyle_plan,
    upsert_journal_timeline,
)


STATUS_LINE_RE = re.compile(r"^\[(\d{1,2}\s+[A-Za-z]{3})\]\s+([^:]+?)(?::\s*(.*))?$")
STATUS_LABEL_TO_KEY = {
    "ongoing": "ongoing",
    "improving": "improving",
    "getting worse": "worsening",
    "marked severe": "severe",
    "resolved": "resolved",
}


def _parse_symptom_notes(raw_notes: str):
    clean_lines = []
    history = []
    for raw in (raw_notes or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        match = STATUS_LINE_RE.match(line)
        if match:
            date_lbl, status_lbl, extra = match.groups()
            key = STATUS_LABEL_TO_KEY.get(status_lbl.strip().lower())
            if key:
                history.append({"date": date_lbl, "state": key, "label": status_lbl.strip(), "note": (extra or "").strip()})
                continue
        clean_lines.append(line)
    return "\n".join(clean_lines), history


class SymptomLogSerializer(serializers.ModelSerializer):
    is_resolved = serializers.SerializerMethodField()
    age_days = serializers.SerializerMethodField()
    needs_followup = serializers.SerializerMethodField()
    current_state = serializers.SerializerMethodField()
    clean_notes = serializers.SerializerMethodField()
    status_history = serializers.SerializerMethodField()

    class Meta:
        model = SymptomLog
        fields = [
            "id",
            "symptom",
            "severity",
            "pain_level",
            "started_at",
            "ended_at",
            "is_resolved",
            "current_state",
            "clean_notes",
            "status_history",
            "age_days",
            "needs_followup",
            "triggers",
            "notes",
            "doctor_consultation_recommended",
            "safety_notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "is_resolved",
            "current_state",
            "clean_notes",
            "status_history",
            "age_days",
            "needs_followup",
            "doctor_consultation_recommended",
            "safety_notes",
            "created_at",
            "updated_at",
        ]

    def get_is_resolved(self, obj):
        return obj.ended_at is not None

    def get_current_state(self, obj):
        if obj.ended_at is not None:
            return "resolved"
        _clean, history = _parse_symptom_notes(obj.notes)
        if history:
            return history[-1]["state"]
        return "ongoing"

    def get_clean_notes(self, obj):
        clean, _history = _parse_symptom_notes(obj.notes)
        return clean

    def get_status_history(self, obj):
        _clean, history = _parse_symptom_notes(obj.notes)
        return history

    def get_age_days(self, obj):
        return max(0, (timezone.now().date() - obj.started_at.date()).days)

    def get_needs_followup(self, obj):
        return obj.ended_at is None and (timezone.now().date() - obj.started_at.date()).days >= 3

    def create(self, validated_data):
        symptom = SymptomLog.objects.create(owner=self.context["request"].user, **validated_data)
        return apply_symptom_safety(symptom)

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        return apply_symptom_safety(instance)


class JournalEntrySerializer(serializers.ModelSerializer):
    class Meta:
        model = JournalEntry
        fields = [
            "id",
            "entry_date",
            "title",
            "notes",
            "mood",
            "stress",
            "sleep_hours",
            "energy",
            "pain",
            "fever_c",
            "weight_kg",
            "systolic_bp",
            "diastolic_bp",
            "blood_sugar_mg_dl",
            "pulse_bpm",
            "water_ml",
            "tags",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def create(self, validated_data):
        entry = JournalEntry.objects.create(owner=self.context["request"].user, **validated_data)
        upsert_journal_timeline(entry)
        return entry

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        upsert_journal_timeline(instance)
        return instance


class LifestylePlanSerializer(serializers.ModelSerializer):
    is_outdated = serializers.SerializerMethodField()
    outdated_reason = serializers.SerializerMethodField()

    class Meta:
        model = LifestylePlan
        fields = [
            "id",
            "plan_type",
            "title",
            "summary",
            "recommendations",
            "restrictions",
            "doctor_consultation_prompts",
            "safety_notes",
            "is_outdated",
            "outdated_reason",
            "input_context",
            "model_name",
            "prompt_version",
            "generated_at",
        ]
        read_only_fields = fields

    def get_is_outdated(self, obj):
        outdated, _reason = compute_plan_freshness(obj)
        return outdated

    def get_outdated_reason(self, obj):
        _outdated, reason = compute_plan_freshness(obj)
        return reason


class LifestylePlanCreateSerializer(serializers.Serializer):
    plan_type = serializers.ChoiceField(choices=LifestylePlan.PlanType.choices)

    def create(self, validated_data):
        return generate_lifestyle_plan(
            owner=self.context["request"].user,
            plan_type=validated_data["plan_type"],
        )
