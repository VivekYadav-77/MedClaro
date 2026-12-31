from django.utils import timezone
from rest_framework import serializers

from documents.models import MedicalDocument
from health_trends.models import TimelineEvent

from .models import (
    Appointment,
    ChildGrowthMeasurement,
    ChildGrowthProfile,
    EcosystemAuditEvent,
    FutureModuleRoadmap,
    HealthEducationContent,
    InsurancePolicy,
    PartnerConnection,
    PartnerIntegrationBoundary,
    SecondOpinionRequest,
    VaccinationRecord,
    WearableDailySummary,
    WearableIntegrationPlan,
    WomensHealthRecord,
)
from .services import (
    audit_ecosystem,
    build_womens_health_prompts,
    create_second_opinion,
    derive_vaccination_status,
    sync_timeline_entry,
    sync_vaccination_timeline,
    sync_wearable_timeline,
    vaccination_reminder_rules,
)


def _validate_owned_doc_id(user, doc_id):
    if doc_id is None:
        return None
    if not MedicalDocument.objects.filter(owner=user, id=doc_id, is_deleted=False).exists():
        raise serializers.ValidationError("Linked document was not found in your Medical Vault.")
    return doc_id


def _validate_owned_doc_ids(user, doc_ids):
    if not doc_ids:
        return []
    cleaned = [int(i) for i in doc_ids]
    found = set(
        MedicalDocument.objects.filter(owner=user, id__in=cleaned, is_deleted=False).values_list("id", flat=True)
    )
    missing = [i for i in cleaned if i not in found]
    if missing:
        raise serializers.ValidationError(f"Document(s) not found in your Medical Vault: {missing}")
    return cleaned


class FutureModuleRoadmapSerializer(serializers.ModelSerializer):
    class Meta:
        model = FutureModuleRoadmap
        fields = [
            "id",
            "module_key",
            "priority",
            "status",
            "user_value",
            "dependencies",
            "profile_connections",
            "timeline_event_types",
            "release_notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


class VaccinationRecordSerializer(serializers.ModelSerializer):
    reminder_rules = serializers.JSONField(read_only=True)
    child_name = serializers.SerializerMethodField()

    class Meta:
        model = VaccinationRecord
        fields = [
            "id",
            "child",
            "child_name",
            "vaccine_name",
            "dose_label",
            "administered_on",
            "next_due_on",
            "status",
            "provider",
            "document_id",
            "reminder_enabled",
            "reminder_rules",
            "notes",
            "completed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "child_name", "reminder_rules", "completed_at", "created_at", "updated_at"]

    def get_child_name(self, obj) -> str | None:
        return obj.child.child_name if obj.child_id and obj.child else None

    def validate_child(self, value):
        if value and value.owner_id != self.context["request"].user.id:
            raise serializers.ValidationError("Child profile not found.")
        return value

    def validate_document_id(self, value):
        return _validate_owned_doc_id(self.context["request"].user, value)

    def create(self, validated_data):
        record = VaccinationRecord(owner=self.context["request"].user, **validated_data)
        record.status = derive_vaccination_status(record)
        if record.status == VaccinationRecord.Status.COMPLETED and not record.completed_at:
            record.completed_at = timezone.now()
        record.reminder_rules = vaccination_reminder_rules(record)
        record.save()
        sync_vaccination_timeline(record)
        audit_ecosystem(record.owner, "vaccination", "created", f"Added vaccine: {record.vaccine_name}")
        return record

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.status = derive_vaccination_status(instance)
        if instance.status == VaccinationRecord.Status.COMPLETED and not instance.completed_at:
            instance.completed_at = timezone.now()
        instance.reminder_rules = vaccination_reminder_rules(instance)
        instance.save()
        sync_vaccination_timeline(instance)
        audit_ecosystem(instance.owner, "vaccination", "updated", f"Updated vaccine: {instance.vaccine_name}")
        return instance


class WomensHealthRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = WomensHealthRecord
        fields = [
            "id",
            "record_type",
            "record_date",
            "cycle_day",
            "symptoms",
            "metrics",
            "doctor_discussion_points",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def create(self, validated_data):
        user = self.context["request"].user
        if not validated_data.get("doctor_discussion_points"):
            validated_data["doctor_discussion_points"] = build_womens_health_prompts(
                user,
                validated_data["record_type"],
                validated_data.get("symptoms"),
            )
        record = WomensHealthRecord.objects.create(owner=user, **validated_data)
        sync_timeline_entry(
            user,
            source_type="womens_health_record",
            source_id=record.id,
            event_type=TimelineEvent.EventType.WOMENS_HEALTH,
            title=f"Women's Health: {record.record_type.replace('_', ' ').title()}",
            summary=record.notes[:160] or f"Logged {record.record_type.replace('_', ' ')} check-in.",
            event_date=record.record_date,
            tags=["womens_health", record.record_type],
            metadata={"cycle_day": record.cycle_day, "symptoms": record.symptoms[:6]},
        )
        return record

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.doctor_discussion_points = build_womens_health_prompts(
            instance.owner,
            instance.record_type,
            instance.symptoms,
        )
        instance.save()
        sync_timeline_entry(
            instance.owner,
            source_type="womens_health_record",
            source_id=instance.id,
            event_type=TimelineEvent.EventType.WOMENS_HEALTH,
            title=f"Women's Health: {instance.record_type.replace('_', ' ').title()}",
            summary=instance.notes[:160] or f"Updated {instance.record_type.replace('_', ' ')} check-in.",
            event_date=instance.record_date,
            tags=["womens_health", instance.record_type],
            metadata={"cycle_day": instance.cycle_day, "symptoms": instance.symptoms[:6]},
        )
        return instance


class ChildGrowthMeasurementSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChildGrowthMeasurement
        fields = [
            "id",
            "measured_on",
            "height_cm",
            "weight_kg",
            "head_circumference_cm",
            "percentile_notes",
            "doctor_prompts",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class ChildGrowthProfileSerializer(serializers.ModelSerializer):
    measurements = ChildGrowthMeasurementSerializer(many=True, read_only=True)
    vaccination_count = serializers.SerializerMethodField()

    class Meta:
        model = ChildGrowthProfile
        fields = [
            "id",
            "child_name",
            "date_of_birth",
            "sex",
            "blood_group",
            "pediatrician",
            "notes",
            "measurements",
            "vaccination_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "measurements", "vaccination_count", "created_at", "updated_at"]

    def get_vaccination_count(self, obj) -> int:
        return obj.vaccinations.count()

    def create(self, validated_data):
        record = ChildGrowthProfile.objects.create(owner=self.context["request"].user, **validated_data)
        audit_ecosystem(record.owner, "child_growth", "created", f"Added child profile: {record.child_name}")
        return record


class InsurancePolicySerializer(serializers.ModelSerializer):
    class Meta:
        model = InsurancePolicy
        fields = [
            "id",
            "provider_name",
            "policy_number",
            "coverage_type",
            "valid_from",
            "valid_until",
            "emergency_claim_phone",
            "document_ids",
            "coverage_summary",
            "share_in_emergency",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_document_ids(self, value):
        return _validate_owned_doc_ids(self.context["request"].user, value)

    def create(self, validated_data):
        record = InsurancePolicy.objects.create(owner=self.context["request"].user, **validated_data)
        sync_timeline_entry(
            record.owner,
            source_type="insurance_policy",
            source_id=record.id,
            event_type=TimelineEvent.EventType.INSURANCE,
            title=f"Insurance: {record.provider_name}",
            summary=f"{record.coverage_type or 'Health policy'} · {record.policy_number}",
            event_date=record.valid_from or timezone.localdate(),
            tags=["insurance"],
            metadata={"share_in_emergency": record.share_in_emergency},
        )
        audit_ecosystem(
            record.owner,
            "insurance",
            "created",
            f"Added insurance policy: {record.provider_name}"
            + (" (Emergency QR enabled)" if record.share_in_emergency else ""),
        )
        return record

    def update(self, instance, validated_data):
        prev_share = instance.share_in_emergency
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        sync_timeline_entry(
            instance.owner,
            source_type="insurance_policy",
            source_id=instance.id,
            event_type=TimelineEvent.EventType.INSURANCE,
            title=f"Insurance: {instance.provider_name}",
            summary=f"{instance.coverage_type or 'Health policy'} · {instance.policy_number}",
            event_date=instance.valid_from or timezone.localdate(),
            tags=["insurance"],
            metadata={"share_in_emergency": instance.share_in_emergency},
        )
        if prev_share != instance.share_in_emergency:
            audit_ecosystem(
                instance.owner,
                "insurance",
                "emergency_share_changed",
                f"{'Enabled' if instance.share_in_emergency else 'Disabled'} Emergency QR sharing for {instance.provider_name}.",
            )
        return instance


class SecondOpinionRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = SecondOpinionRequest
        fields = [
            "id",
            "summary_title",
            "concern",
            "related_document_ids",
            "related_timeline_event_ids",
            "discussion_points",
            "questions_to_ask",
            "relevant_findings",
            "missing_tests_to_discuss",
            "safety_language",
            "status",
            "ai_generated",
            "model_name",
            "prompt_version",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "summary_title",
            "discussion_points",
            "questions_to_ask",
            "relevant_findings",
            "missing_tests_to_discuss",
            "safety_language",
            "status",
            "ai_generated",
            "model_name",
            "prompt_version",
            "created_at",
            "updated_at",
        ]

    def validate_related_document_ids(self, value):
        return _validate_owned_doc_ids(self.context["request"].user, value)

    def create(self, validated_data):
        return create_second_opinion(self.context["request"].user, validated_data)


class AppointmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Appointment
        fields = [
            "id",
            "title",
            "doctor_name",
            "specialty",
            "clinic",
            "doctor_phone",
            "appointment_at",
            "visit_reason",
            "status",
            "prepared_questions",
            "doctor_summary_id",
            "second_opinion_id",
            "document_ids",
            "share_in_emergency",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_document_ids(self, value):
        return _validate_owned_doc_ids(self.context["request"].user, value)

    def create(self, validated_data):
        record = Appointment.objects.create(owner=self.context["request"].user, **validated_data)
        sync_timeline_entry(
            record.owner,
            source_type="appointment",
            source_id=record.id,
            event_type=TimelineEvent.EventType.APPOINTMENT,
            title=f"Appointment: {record.title}",
            summary=f"{record.doctor_name or 'Doctor visit'}{f' · {record.specialty}' if record.specialty else ''} ({record.status}).",
            event_date=record.appointment_at.date(),
            tags=["appointment", record.status],
            metadata={"clinic": record.clinic, "share_in_emergency": record.share_in_emergency},
        )
        audit_ecosystem(record.owner, "appointments", "created", f"Scheduled appointment: {record.title}")
        return record

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        sync_timeline_entry(
            instance.owner,
            source_type="appointment",
            source_id=instance.id,
            event_type=TimelineEvent.EventType.APPOINTMENT,
            title=f"Appointment: {instance.title}",
            summary=f"{instance.doctor_name or 'Doctor visit'}{f' · {instance.specialty}' if instance.specialty else ''} ({instance.status}).",
            event_date=instance.appointment_at.date(),
            tags=["appointment", instance.status],
            metadata={"clinic": instance.clinic, "share_in_emergency": instance.share_in_emergency},
        )
        return instance


class HealthEducationContentSerializer(serializers.ModelSerializer):
    class Meta:
        model = HealthEducationContent
        fields = [
            "id",
            "title",
            "content_type",
            "audience",
            "summary",
            "tags",
            "related_profile_fields",
            "medical_review_status",
            "source_note",
            "reading_minutes",
            "language",
            "created_at",
        ]


class WearableIntegrationPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = WearableIntegrationPlan
        fields = [
            "id",
            "provider",
            "metrics",
            "sync_frequency",
            "consent_scopes",
            "is_active",
            "last_sync_status",
            "last_synced_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "last_sync_status", "last_synced_at", "created_at", "updated_at"]

    def create(self, validated_data):
        plan = WearableIntegrationPlan.objects.create(owner=self.context["request"].user, **validated_data)
        audit_ecosystem(plan.owner, "wearables", "plan_created", f"Added wearable plan: {plan.provider}")
        return plan


class WearableDailySummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = WearableDailySummary
        fields = [
            "id",
            "plan",
            "recorded_on",
            "steps",
            "sleep_hours",
            "resting_heart_rate",
            "spo2_percent",
            "weight_kg",
            "active_minutes",
            "source",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_plan(self, value):
        if value and value.owner_id != self.context["request"].user.id:
            raise serializers.ValidationError("Wearable plan not found.")
        return value

    def create(self, validated_data):
        user = self.context["request"].user
        source = validated_data.pop("source", WearableDailySummary.Source.MANUAL)
        recorded_on = validated_data.pop("recorded_on")
        obj, _created = WearableDailySummary.objects.update_or_create(
            owner=user,
            recorded_on=recorded_on,
            source=source,
            defaults=validated_data,
        )
        sync_wearable_timeline(obj)
        return obj

    def update(self, instance, validated_data):
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        sync_wearable_timeline(instance)
        return instance


class PartnerIntegrationBoundarySerializer(serializers.ModelSerializer):
    class Meta:
        model = PartnerIntegrationBoundary
        fields = [
            "id",
            "partner_type",
            "inbound_data",
            "outbound_data",
            "consent_required",
            "permission_boundary",
            "audit_events",
            "status",
        ]


class PartnerConnectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PartnerConnection
        fields = [
            "id",
            "partner_type",
            "provider_name",
            "consent_scopes",
            "shared_document_ids",
            "status",
            "last_shared_at",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def validate_shared_document_ids(self, value):
        return _validate_owned_doc_ids(self.context["request"].user, value)

    def create(self, validated_data):
        user = self.context["request"].user
        if validated_data.get("shared_document_ids") and not validated_data.get("last_shared_at"):
            validated_data["last_shared_at"] = timezone.now()
        conn = PartnerConnection.objects.create(owner=user, **validated_data)
        audit_ecosystem(
            user,
            f"partner_{conn.partner_type}",
            "connected",
            f"Recorded consent boundary for {conn.provider_name} ({conn.partner_type}).",
        )
        return conn

    def update(self, instance, validated_data):
        prev_status = instance.status
        for field, value in validated_data.items():
            setattr(instance, field, value)
        if validated_data.get("shared_document_ids"):
            instance.last_shared_at = timezone.now()
        instance.save()
        if prev_status != instance.status:
            audit_ecosystem(
                instance.owner,
                f"partner_{instance.partner_type}",
                f"status_{instance.status}",
                f"Changed {instance.provider_name} status from {prev_status} to {instance.status}.",
            )
        return instance


class EcosystemAuditEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = EcosystemAuditEvent
        fields = ["id", "module", "action", "summary", "metadata", "created_at"]
