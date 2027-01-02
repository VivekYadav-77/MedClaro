from __future__ import annotations

import csv
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
import io
import json
import logging

from django.db import transaction
from django.db.models import Avg, Sum
from django.utils import timezone
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from ai_services.gemini_config import GEMINI_MODULES
from documents.models import MedicalDocument
from health_trends.models import TimelineEvent
from medication_intelligence.models import Medication
from report_analysis.models import ReportAnalysis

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
    UserEducationState,
    VaccinationRecord,
    WearableDailySummary,
    WearableIntegrationPlan,
    WomensHealthRecord,
)


logger = logging.getLogger(__name__)
SECOND_OPINION_PROMPT_VERSION = "second-opinion-safety-v2-gemini"
MAX_WEARABLE_CSV_BYTES = 2 * 1024 * 1024
MAX_WEARABLE_CSV_ROWS = 366

URGENT_CONCERN_TERMS = {
    "chest pain",
    "trouble breathing",
    "shortness of breath",
    "overdose",
    "fainting",
    "unconscious",
    "stroke",
    "severe allergic reaction",
    "anaphylaxis",
    "suicide",
    "self-harm",
    "heavy bleeding",
    "emergency",
    "urgent",
}

SECOND_OPINION_SYSTEM_INSTRUCTION = (
    "You are MedClaro preparing a calm, structured, safety-reviewed second-opinion "
    "discussion packet for a patient to bring to a qualified doctor.\n"
    "Rules:\n"
    "1. NEVER diagnose, rule out a condition, or recommend starting/stopping/changing treatment.\n"
    "2. Ground relevant_findings strictly in the provided reports, medications, allergies, and user concern.\n"
    "3. Keep discussion_points, questions_to_ask, and missing_tests_to_discuss crisp, practical, and easy to read.\n"
    "4. If the concern contains urgent symptoms, clearly advise immediate emergency care."
)


class SecondOpinionSchema(BaseModel):
    summary_title: str = Field(description="Short 4-7 word title for the second-opinion packet.")
    discussion_points: list[str] = Field(description="3-5 concrete points to review with the doctor.")
    questions_to_ask: list[str] = Field(description="4-6 clear questions grounded in the patient's records.")
    relevant_findings: list[str] = Field(description="3-5 factual findings pulled from provided reports/meds/concern.")
    missing_tests_to_discuss: list[str] = Field(description="2-4 repeat, follow-up, or clarifying tests worth asking about.")


ROADMAP_BLUEPRINT = [
    {
        "module_key": FutureModuleRoadmap.ModuleKey.VACCINATION,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Prevent missed vaccines and connect certificates to the Medical Vault.",
        "dependencies": ["health_profile", "timeline_events", "document_vault"],
        "profile_connections": ["age", "known_conditions", "pregnancy_status", "family_members"],
        "timeline_event_types": ["vaccination"],
        "release_notes": ["Full CRUD, certificate vault link, child link, due/overdue reminders, and Hub + Timeline integration."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.APPOINTMENTS,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Organize doctor visits with attached summaries, questions, and emergency contacts.",
        "dependencies": ["health_profile", "timeline_events", "family_care"],
        "profile_connections": ["emergency_contacts", "doctor_summaries"],
        "timeline_event_types": ["appointment"],
        "release_notes": ["Full CRUD, opt-in Emergency QR doctor contact, Hub reminders, and Timeline integration."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.WOMENS_HEALTH,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Track cycles, pregnancy context, PCOS, menopause, iron, and calcium patterns.",
        "dependencies": ["health_profile", "daily_health", "report_analysis"],
        "profile_connections": ["gender", "pregnancy_status", "age", "biomarker_results"],
        "timeline_event_types": ["womens_health"],
        "release_notes": ["Biomarker-aware discussion prompts only; strictly owner-private by default."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.CHILD_GROWTH,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Help families organize child growth measurements, charts, vaccines, and pediatric prompts.",
        "dependencies": ["family_care", "health_profile", "timeline_events"],
        "profile_connections": ["family_role", "child_profile", "vaccination_records"],
        "timeline_event_types": ["child_growth"],
        "release_notes": ["Integrated inside Family Care with growth chart and linked pediatric vaccines."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.INSURANCE,
        "priority": FutureModuleRoadmap.Priority.NEXT,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Keep insurance cards, invoices, bills, and claim details accessible during care.",
        "dependencies": ["document_vault", "emergency_profile", "permission_model"],
        "profile_connections": ["emergency_contacts", "family_permissions"],
        "timeline_event_types": ["insurance"],
        "release_notes": ["Emergency QR shows ONLY explicitly opted-in policy provider, number, and claim phone."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.VAULT_EXPANSION,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Categorize MRI, CT scans, bills, insurance documents, and vaccination certificates.",
        "dependencies": ["document_vault"],
        "profile_connections": ["document_vault"],
        "timeline_event_types": ["report", "prescription"],
        "release_notes": ["All anchor document types active with smart handoff routing."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.SECOND_OPINION,
        "priority": FutureModuleRoadmap.Priority.NEXT,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Organize reports, findings, missing tests, and questions before seeking another doctor.",
        "dependencies": ["report_analysis", "timeline_events", "ai_safety_framework"],
        "profile_connections": ["conditions", "allergies", "medications", "recent_reports"],
        "timeline_event_types": ["second_opinion"],
        "release_notes": ["Gemini safety_review integration with deterministic fallback when offline."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.EDUCATION,
        "priority": FutureModuleRoadmap.Priority.NEXT,
        "status": FutureModuleRoadmap.Status.ACTIVE,
        "user_value": "Offer personalized, plain-language learning articles matched to your profile and labs.",
        "dependencies": ["health_profile", "report_analysis"],
        "profile_connections": ["age", "gender", "known_conditions", "biomarker_results"],
        "timeline_event_types": [],
        "release_notes": ["Searchable, filterable, bookmarkable library with profile-based recommendations."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.NUTRITION,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Personalized diet planning connected to food preference, allergies, and lab results.",
        "dependencies": ["daily_health", "health_profile", "report_analysis"],
        "profile_connections": ["food_preference", "allergies", "biomarker_results"],
        "timeline_event_types": ["journal"],
        "release_notes": ["Powered by Daily Health LifestylePlan (diet)."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.FITNESS,
        "priority": FutureModuleRoadmap.Priority.NOW,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Gentle exercise recommendations grounded in sleep, activity, and wearable steps.",
        "dependencies": ["daily_health", "wearables"],
        "profile_connections": ["exercise", "weight_kg", "known_conditions"],
        "timeline_event_types": ["wearable"],
        "release_notes": ["Powered by Daily Health LifestylePlan (exercise) + wearable trend strip."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.MENTAL_WELLNESS,
        "priority": FutureModuleRoadmap.Priority.NEXT,
        "status": FutureModuleRoadmap.Status.INTEGRATED,
        "user_value": "Track mood, stress, and sleep reflections with gentle escalation prompts.",
        "dependencies": ["daily_health"],
        "profile_connections": ["sleep_hours", "journal_entries"],
        "timeline_event_types": ["journal"],
        "release_notes": ["Integrated inside Daily Health with calm 7-day mood/stress summary."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.PREVENTIVE,
        "priority": FutureModuleRoadmap.Priority.NEXT,
        "status": FutureModuleRoadmap.Status.ACTIVE,
        "user_value": "Checklist highlighting overdue vaccines, upcoming visits, stale labs, and profile gaps.",
        "dependencies": ["vaccination", "appointments", "report_analysis", "health_profile"],
        "profile_connections": ["age", "gender", "privacy_consent"],
        "timeline_event_types": ["vaccination", "appointment"],
        "release_notes": ["Educational discussion prompts only; no automated clinical decisions."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.WEARABLES,
        "priority": FutureModuleRoadmap.Priority.LATER,
        "status": FutureModuleRoadmap.Status.MANUAL_READY,
        "user_value": "Bring steps, sleep, heart rate, oxygen, weight, and activity into longitudinal context.",
        "dependencies": ["consent_scopes", "partner_availability", "timeline_events"],
        "profile_connections": ["activity_level", "sleep_hours", "weight_kg"],
        "timeline_event_types": ["wearable"],
        "release_notes": ["Consent scopes, manual entry, CSV import, and 7-day trend aggregation are live; live Apple/Google OAuth awaits partner keys."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.HOSPITALS,
        "priority": FutureModuleRoadmap.Priority.LATER,
        "status": FutureModuleRoadmap.Status.PARTNER_PENDING,
        "user_value": "Track hospital record sharing consents and document-scoped exports cleanly.",
        "dependencies": ["document_vault", "permission_model"],
        "profile_connections": ["emergency_profile", "doctor_summaries"],
        "timeline_event_types": ["doctor_summary"],
        "release_notes": ["Admin-only future scope — not visible or accessible to common users. Direct EHR sync awaits partner API credentials."],
    },
    {
        "module_key": FutureModuleRoadmap.ModuleKey.PHARMACY,
        "priority": FutureModuleRoadmap.Priority.LATER,
        "status": FutureModuleRoadmap.Status.PARTNER_PENDING,
        "user_value": "Manage pharmacy prescription-sharing consent and refill tracking boundaries.",
        "dependencies": ["medication_intelligence", "permission_model"],
        "profile_connections": ["allergies", "medications"],
        "timeline_event_types": ["prescription"],
        "release_notes": ["Admin-only future scope — not visible or accessible to common users. Automated refill API awaits partner credentials."],
    },
]

EDUCATION_BLUEPRINT = [
    {
        "title": "Understanding HbA1c",
        "content_type": HealthEducationContent.ContentType.BIOMARKER,
        "audience": "preventive_health",
        "summary": "Explains what 3-month average blood sugar (HbA1c) reflects and which questions to ask your doctor about long-term glucose balance.",
        "tags": ["blood sugar", "glucose", "diabetes", "hba1c", "preventive"],
        "related_profile_fields": ["age", "family_history", "biomarker_results"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 3,
    },
    {
        "title": "Making Sense of LDL & HDL Cholesterol",
        "content_type": HealthEducationContent.ContentType.BIOMARKER,
        "audience": "preventive_health",
        "summary": "Breaks down lipid panels in everyday words — why LDL, HDL, and triglycerides matter together rather than as isolated numbers.",
        "tags": ["cholesterol", "ldl", "hdl", "triglycerides", "heart", "lipid"],
        "related_profile_fields": ["age", "family_history", "exercise", "biomarker_results"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 4,
    },
    {
        "title": "Thyroid Panel Basics (TSH, T3, T4)",
        "content_type": HealthEducationContent.ContentType.BIOMARKER,
        "audience": "general",
        "summary": "Covers how TSH responds to thyroid hormones, common reasons levels fluctuate, and what context to bring to an endocrinology visit.",
        "tags": ["thyroid", "tsh", "fatigue", "metabolism"],
        "related_profile_fields": ["known_conditions", "biomarker_results"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 3,
    },
    {
        "title": "Vitamin D & Bone Health Basics",
        "content_type": HealthEducationContent.ContentType.BIOMARKER,
        "audience": "general",
        "summary": "Plain-language guide to Vitamin D testing, safe sunlight/food sources, and questions to ask before starting any supplement.",
        "tags": ["vitamin d", "bone", "fatigue", "calcium", "supplement"],
        "related_profile_fields": ["food_preference", "biomarker_results"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 3,
    },
    {
        "title": "Iron, Calcium, And Fatigue",
        "content_type": HealthEducationContent.ContentType.ARTICLE,
        "audience": "womens_health",
        "summary": "Connects ferritin, hemoglobin, iron, and calcium markers with everyday energy symptoms and practical doctor discussion prompts.",
        "tags": ["iron", "ferritin", "calcium", "hemoglobin", "fatigue", "womens health"],
        "related_profile_fields": ["gender", "pregnancy_status", "biomarker_results"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 4,
    },
    {
        "title": "PCOS & Cycle Tracking Preparation",
        "content_type": HealthEducationContent.ContentType.CONDITION,
        "audience": "womens_health",
        "summary": "Shows which cycle lengths, symptoms, and lab dates are most useful to track before visiting a gynecologist.",
        "tags": ["pcos", "period", "cycle", "hormones", "womens health"],
        "related_profile_fields": ["gender", "age", "known_conditions"],
        "source_note": "Educational summary for clinician discussion.",
        "reading_minutes": 4,
    },
    {
        "title": "Adult & Seasonal Vaccine Checklist Guide",
        "content_type": HealthEducationContent.ContentType.ARTICLE,
        "audience": "preventive_health",
        "summary": "Explains why keeping flu, tetanus, hepatitis, and travel certificates organized helps doctors avoid duplicate or missed doses.",
        "tags": ["vaccine", "vaccination", "influenza", "preventive", "immunity"],
        "related_profile_fields": ["age", "known_conditions", "pregnancy_status"],
        "source_note": "Always confirm vaccine timing with a licensed clinician.",
        "reading_minutes": 3,
    },
    {
        "title": "Pediatric Growth Measurements Explained",
        "content_type": HealthEducationContent.ContentType.ARTICLE,
        "audience": "family_care",
        "summary": "Why pediatricians look at growth trends over multiple visits — not single height or weight readings — alongside nutrition and milestones.",
        "tags": ["child", "growth", "pediatric", "height", "weight", "family"],
        "related_profile_fields": ["family_history"],
        "source_note": "Percentile interpretation requires a pediatrician.",
        "reading_minutes": 3,
    },
    {
        "title": "Balanced Plate & Blood Sugar Habits",
        "content_type": HealthEducationContent.ContentType.FOOD,
        "audience": "general",
        "summary": "Simple fiber, protein, and hydration habits to discuss with a clinician or dietitian alongside your food preference and lab trends.",
        "tags": ["nutrition", "diet", "food", "blood sugar", "vegetarian", "vegan"],
        "related_profile_fields": ["food_preference", "known_conditions"],
        "source_note": "Educational nutrition prompts; not a medical diet prescription.",
        "reading_minutes": 3,
    },
    {
        "title": "Walking Plan Basics",
        "content_type": HealthEducationContent.ContentType.EXERCISE,
        "audience": "general",
        "summary": "A gentle starting guide for discussing step targets, pacing, and safe activity progression with your doctor.",
        "tags": ["fitness", "walking", "steps", "heart health", "exercise"],
        "related_profile_fields": ["exercise", "weight_kg", "known_conditions"],
        "source_note": "Clear new exercise programs with your doctor if managing conditions.",
        "reading_minutes": 3,
    },
    {
        "title": "Stress, Sleep & Daily Mood Check-Ins",
        "content_type": HealthEducationContent.ContentType.ARTICLE,
        "audience": "mental_wellness",
        "summary": "How noting mood, stress, and sleep hours side-by-side helps you spot burnout patterns and bring concrete facts to appointments.",
        "tags": ["stress", "sleep", "mood", "mental wellness", "fatigue"],
        "related_profile_fields": ["sleep_hours"],
        "source_note": "If feeling overwhelmed or unsafe, seek immediate qualified support.",
        "reading_minutes": 3,
    },
    {
        "title": "Preparing for a Second-Opinion Visit",
        "content_type": HealthEducationContent.ContentType.VIDEO,
        "audience": "general",
        "summary": "A step-by-step checklist for organizing lab PDFs, active vs. past medicines, and 5 clear questions before seeing a second specialist.",
        "tags": ["second opinion", "doctor visit", "appointment", "questions"],
        "related_profile_fields": ["known_conditions", "allergies"],
        "source_note": "Educational visit-prep guide.",
        "reading_minutes": 2,
    },
]

INTEGRATION_BLUEPRINT = [
    {
        "partner_type": PartnerIntegrationBoundary.PartnerType.HOSPITAL,
        "inbound_data": ["visit summaries", "lab orders", "discharge summaries"],
        "outbound_data": ["doctor summary", "selected reports", "emergency profile"],
        "permission_boundary": "Share only user-selected records or doctor-mode packets with explicit consent.",
        "audit_events": ["hospital_connected", "record_shared", "consent_revoked"],
    },
    {
        "partner_type": PartnerIntegrationBoundary.PartnerType.PHARMACY,
        "inbound_data": ["dispensed medicines", "refill status", "invoice"],
        "outbound_data": ["active prescription", "allergy warnings"],
        "permission_boundary": "Never share full health timeline with pharmacies; use medication-specific consent.",
        "audit_events": ["pharmacy_connected", "prescription_shared", "refill_imported"],
    },
    {
        "partner_type": PartnerIntegrationBoundary.PartnerType.APPOINTMENT,
        "inbound_data": ["appointment date", "doctor specialty", "visit reason"],
        "outbound_data": ["prepared questions", "doctor summary"],
        "permission_boundary": "Appointment systems receive scheduling context, not full medical history by default.",
        "audit_events": ["appointment_created", "doctor_packet_attached"],
    },
    {
        "partner_type": PartnerIntegrationBoundary.PartnerType.INSURANCE,
        "inbound_data": ["policy metadata", "claim status", "cashless eligibility"],
        "outbound_data": ["claim documents", "bills", "selected invoices"],
        "permission_boundary": "Insurance sharing is document-scoped and separate from family or doctor permissions.",
        "audit_events": ["policy_linked", "claim_document_shared", "claim_status_imported"],
    },
]


def audit_ecosystem(owner, module: str, action: str, summary: str, metadata: dict | None = None) -> None:
    try:
        EcosystemAuditEvent.objects.create(
            owner=owner,
            module=module,
            action=action,
            summary=summary[:260],
            metadata=metadata or {},
        )
    except Exception:
        logger.exception("Failed to write ecosystem audit event module=%s action=%s", module, action)


def sync_timeline_entry(
    owner,
    *,
    source_type: str,
    source_id: int,
    event_type: str,
    title: str,
    summary: str,
    event_date: date,
    tags: list[str] | None = None,
    metadata: dict | None = None,
) -> None:
    try:
        TimelineEvent.objects.update_or_create(
            owner=owner,
            source_type=source_type,
            source_id=source_id,
            event_type=event_type,
            defaults={
                "title": title[:180],
                "summary": summary,
                "event_date": event_date,
                "tags": (tags or [])[:8],
                "metadata": metadata or {},
            },
        )
    except Exception:
        logger.exception(
            "Failed to sync timeline entry source_type=%s source_id=%s",
            source_type,
            source_id,
        )


def delete_timeline_entry(owner, *, source_type: str, source_id: int) -> None:
    try:
        TimelineEvent.objects.filter(
            owner=owner,
            source_type=source_type,
            source_id=source_id,
        ).delete()
    except Exception:
        logger.exception(
            "Failed to delete timeline entry source_type=%s source_id=%s",
            source_type,
            source_id,
        )


def ensure_roadmap(owner) -> list[FutureModuleRoadmap]:
    records = []
    for item in ROADMAP_BLUEPRINT:
        record, _created = FutureModuleRoadmap.objects.update_or_create(
            owner=owner,
            module_key=item["module_key"],
            defaults=item,
        )
        records.append(record)
    return records


def build_ecosystem_strategy(owner) -> dict:
    roadmap = ensure_roadmap(owner)
    return {
        "roadmap": [
            {
                "module_key": item.module_key,
                "priority": item.priority,
                "status": item.status,
                "user_value": item.user_value,
                "dependencies": item.dependencies,
                "profile_connections": item.profile_connections,
                "timeline_event_types": item.timeline_event_types,
            }
            for item in roadmap
        ],
        "data_extension_strategy": {
            "principle": "All ecosystem modules extend profile, vault, timeline, and permissions without replacing core records.",
            "profile_anchor": "Store module-owned records with owner scope and summarize only bounded context into AI prompts.",
            "timeline_anchor": "Major module events automatically synchronize into Health Timeline.",
            "vault_anchor": [
                "mri",
                "ct",
                "invoice",
                "bill",
                "insurance_document",
                "vaccination_certificate",
            ],
        },
        "health_education_strategy": {
            "content_types": ["biomarker", "condition", "food", "exercise", "video", "article"],
            "review_policy": "Medical review is required before production education content is recommended.",
            "personalization": "Match tags to profile fields, biomarkers, medicines, symptoms, and language preferences.",
        },
        "advanced_ai_safety": second_opinion_safety_language(),
    }


def vaccination_reminder_rules(record: VaccinationRecord) -> list[str]:
    if record.status == VaccinationRecord.Status.COMPLETED:
        if record.next_due_on:
            days = (record.next_due_on - timezone.localdate()).days
            if days < 0:
                return ["Booster/next dose appears overdue; discuss catch-up timing with a qualified clinician."]
            if days <= 30:
                return ["Next dose due within 30 days; reminder shown in Health Hub and Care Center."]
            return [f"Completed. Next reminder scheduled before {record.next_due_on.isoformat()}."]
        return ["Marked completed. Keep certificate linked in your Medical Vault."]
    if record.status == VaccinationRecord.Status.SKIPPED:
        return ["Marked skipped; discuss alternatives with your clinician anytime."]
    if not record.next_due_on:
        return ["No due date set; keep certificate linked in the Medical Vault."]
    today = timezone.localdate()
    days_until_due = (record.next_due_on - today).days
    if days_until_due < 0:
        return ["Dose appears overdue; discuss catch-up timing with a qualified clinician."]
    if days_until_due <= 30:
        return ["Dose due within 30 days; show reminder in Health Hub and Timeline."]
    return ["Schedule a reminder 30 days before due date and again 7 days before due date."]


def derive_vaccination_status(record: VaccinationRecord) -> str:
    if record.status in {VaccinationRecord.Status.COMPLETED, VaccinationRecord.Status.SKIPPED}:
        return record.status
    if record.next_due_on and record.next_due_on < timezone.localdate():
        return VaccinationRecord.Status.OVERDUE
    if record.administered_on and not record.next_due_on:
        return VaccinationRecord.Status.COMPLETED
    return VaccinationRecord.Status.SCHEDULED


def sync_vaccination_timeline(record: VaccinationRecord) -> None:
    event_date = record.administered_on or record.next_due_on or timezone.localdate()
    status_label = record.status.replace("_", " ").capitalize()
    child_suffix = f" ({record.child.child_name})" if record.child_id and record.child else ""
    sync_timeline_entry(
        record.owner,
        source_type="vaccination_record",
        source_id=record.id,
        event_type=TimelineEvent.EventType.VACCINATION,
        title=f"Vaccine: {record.vaccine_name}{child_suffix}",
        summary=f"{status_label}{f' · {record.dose_label}' if record.dose_label else ''}{f' · {record.provider}' if record.provider else ''}.",
        event_date=event_date,
        tags=["vaccination", record.status, record.vaccine_name.lower()[:32]],
        metadata={
            "status": record.status,
            "dose_label": record.dose_label,
            "next_due_on": record.next_due_on.isoformat() if record.next_due_on else None,
            "document_id": record.document_id,
            "child_id": record.child_id,
        },
    )


def build_womens_health_prompts(owner, record_type: str, symptoms: list[str] | None = None) -> list[str]:
    prompts: list[str] = []
    profile = getattr(owner, "health_profile", None)
    symptom_set = {s.lower().strip() for s in (symptoms or []) if s}

    type_prompt_map = {
        WomensHealthRecord.RecordType.PERIOD: "Share cycle length, flow changes, and any severe pain with your clinician.",
        WomensHealthRecord.RecordType.PREGNANCY: "Review supplements, vaccinations, and red-flag symptoms with your OB/GYN.",
        WomensHealthRecord.RecordType.PCOS: "Ask how hormone labs, insulin resistance checks, and lifestyle habits fit together.",
        WomensHealthRecord.RecordType.MENOPAUSE: "Discuss sleep, hot flashes, bone density, and heart-health screening timing.",
        WomensHealthRecord.RecordType.IRON: "Ask whether ferritin, CBC, and iron studies should be repeated together.",
        WomensHealthRecord.RecordType.CALCIUM: "Discuss calcium intake, Vitamin D levels, and bone-health habits.",
    }
    if record_type in type_prompt_map:
        prompts.append(type_prompt_map[record_type])

    if profile and profile.privacy_consent and profile.pregnancy_status:
        prompts.append(f"Confirm medicine and supplement safety given saved status: {profile.pregnancy_status}.")

    if "fatigue" in symptom_set or "tiredness" in symptom_set:
        prompts.append("Since fatigue was noted, ask about iron/ferritin, B12, Vitamin D, and thyroid markers.")

    recent_report = (
        ReportAnalysis.objects.filter(
            owner=owner,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
        )
        .prefetch_related("biomarkers")
        .order_by("-created_at")
        .first()
    )
    if recent_report:
        relevant_names = ("iron", "ferritin", "hemoglobin", "calcium", "vitamin d", "tsh", "hba1c")
        flagged = []
        for bm in recent_report.biomarkers.all():
            name_low = bm.name.lower()
            if bm.status != "normal" and any(key in name_low for key in relevant_names):
                flagged.append(f"{bm.name} ({bm.value} {bm.unit})")
        if flagged:
            prompts.append(
                f"Recent lab markers worth reviewing alongside this entry: {', '.join(flagged[:3])}."
            )

    if not prompts:
        prompts.append(
            "Discuss recurring patterns, severe symptoms, or abnormal iron/calcium markers with a clinician."
        )
    return prompts[:4]


def second_opinion_safety_language() -> dict:
    return {
        "model": GEMINI_MODULES["safety_review"].model,
        "prompt_version": SECOND_OPINION_PROMPT_VERSION,
        "rules": [
            "Frame output as preparation for a qualified doctor, not a diagnosis.",
            "Separate extracted findings from suggested discussion points.",
            "Do not recommend stopping, starting, or changing treatment.",
            "Escalate urgent symptoms toward emergency care instead of second-opinion planning.",
        ],
        "sections": [
            "discussion_points",
            "questions_to_ask",
            "relevant_findings",
            "missing_tests_to_discuss",
        ],
    }


def _collect_second_opinion_context(owner, doc_ids: list[int], event_ids: list[int]) -> dict:
    profile = getattr(owner, "health_profile", None)
    profile_info = {}
    if profile and profile.privacy_consent:
        profile_info = {
            "age": profile.age,
            "gender": profile.gender,
            "allergies": list(profile.allergies.values_list("name", flat=True)),
            "conditions": list(profile.known_conditions.values_list("name", flat=True)),
        }

    report_qs = (
        ReportAnalysis.objects.filter(owner=owner, status=ReportAnalysis.ProcessingStatus.COMPLETED)
        .select_related("document")
        .prefetch_related("biomarkers")
        .order_by("-created_at")
    )
    if doc_ids:
        selected_reports = list(report_qs.filter(document_id__in=doc_ids)[:5])
    else:
        selected_reports = list(report_qs[:3])

    reports_payload = [
        {
            "title": r.document.title,
            "date": r.document.source_date.isoformat() if r.document.source_date else None,
            "health_score": r.health_score,
            "status": r.health_status,
            "abnormal_biomarkers": [
                f"{b.name}: {b.value} {b.unit} (ref {b.normal_range})"
                for b in r.biomarkers.all()
                if b.status != "normal"
            ][:8],
        }
        for r in selected_reports
    ]

    meds = list(Medication.objects.filter(owner=owner).order_by("-created_at")[:10])
    meds_payload = [f"{m.brand_name} {m.strength}".strip() for m in meds]

    timeline_qs = TimelineEvent.objects.filter(owner=owner).order_by("-event_date")
    if event_ids:
        events = list(timeline_qs.filter(id__in=event_ids)[:8])
    else:
        events = list(timeline_qs[:5])
    events_payload = [
        {"date": ev.event_date.isoformat(), "type": ev.event_type, "title": ev.title, "summary": ev.summary[:120]}
        for ev in events
    ]

    return {
        "profile": profile_info,
        "reports": reports_payload,
        "medications": meds_payload,
        "timeline_events": events_payload,
    }


def create_second_opinion(owner, data: dict) -> SecondOpinionRequest:
    concern = data["concern"]
    doc_ids = data.get("related_document_ids", []) or []
    event_ids = data.get("related_timeline_event_ids", []) or []
    safety = second_opinion_safety_language()
    urgent_hits = sorted(term for term in URGENT_CONCERN_TERMS if term in concern.lower())
    safety_rules = list(safety["rules"])
    if urgent_hits:
        safety_rules.insert(
            0,
            f"URGENT: Your note mentions {', '.join(urgent_hits)}. Seek immediate local emergency care rather than waiting for a second opinion.",
        )

    context = _collect_second_opinion_context(owner, doc_ids, event_ids)
    config = GEMINI_MODULES["safety_review"]

    ai_generated = False
    summary_title = f"Second opinion: {concern[:56].strip()}"
    discussion_points = [
        "Ask the doctor to review whether the current findings fit together clinically.",
        "Confirm which symptoms, medicines, and report dates are most important.",
    ]
    questions_to_ask = [
        "What are the likely next steps to clarify this concern?",
        "Are there warning signs that should prompt urgent care?",
    ]
    relevant_findings = [
        f"User concern summary: {concern[:160]}",
    ]
    for report in context["reports"][:2]:
        if report["abnormal_biomarkers"]:
            relevant_findings.append(
                f"{report['title']}: {', '.join(report['abnormal_biomarkers'][:3])}"
            )
    if context["medications"]:
        relevant_findings.append(
            f"Saved medicines to review together: {', '.join(context['medications'][:4])}"
        )
    missing_tests_to_discuss = [
        "Ask whether any repeat, imaging, or specialist tests are appropriate.",
        "Do not order tests based only on AI output.",
    ]

    if config.api_key:
        try:
            prompt = (
                f"USER CONCERN:\n{concern}\n\n"
                f"PATIENT CONTEXT (JSON):\n{json.dumps(context, default=str)}\n\n"
                "Generate a clear, concise second-opinion doctor preparation packet."
            )
            client = genai.Client(api_key=config.api_key)
            res = client.models.generate_content(
                model=config.model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=SECOND_OPINION_SYSTEM_INSTRUCTION,
                    response_mime_type="application/json",
                    response_schema=SecondOpinionSchema,
                    temperature=0.2,
                ),
            )
            parsed = getattr(res, "parsed", None)
            if parsed is None and getattr(res, "text", None):
                parsed = SecondOpinionSchema.model_validate_json(res.text.strip())
            if parsed is not None:
                data_obj = parsed if isinstance(parsed, SecondOpinionSchema) else SecondOpinionSchema.model_validate(parsed)
                summary_title = data_obj.summary_title[:180]
                discussion_points = data_obj.discussion_points[:6]
                questions_to_ask = data_obj.questions_to_ask[:6]
                relevant_findings = data_obj.relevant_findings[:6]
                missing_tests_to_discuss = data_obj.missing_tests_to_discuss[:5]
                ai_generated = True
        except Exception:
            logger.exception("Gemini second opinion call failed; falling back to structured template.")

    record = SecondOpinionRequest.objects.create(
        owner=owner,
        summary_title=summary_title,
        concern=concern,
        related_document_ids=doc_ids,
        related_timeline_event_ids=event_ids,
        discussion_points=discussion_points,
        questions_to_ask=questions_to_ask,
        relevant_findings=relevant_findings,
        missing_tests_to_discuss=missing_tests_to_discuss,
        safety_language=safety_rules,
        status=SecondOpinionRequest.Status.READY_FOR_DOCTOR,
        ai_generated=ai_generated,
        model_name=config.model,
        prompt_version=SECOND_OPINION_PROMPT_VERSION,
    )
    sync_timeline_entry(
        owner,
        source_type="second_opinion",
        source_id=record.id,
        event_type=TimelineEvent.EventType.SECOND_OPINION,
        title=record.summary_title or "Second-opinion packet",
        summary=record.concern[:180],
        event_date=timezone.localdate(),
        tags=["second_opinion", "doctor_prep"],
        metadata={"ai_generated": ai_generated, "document_count": len(doc_ids)},
    )
    audit_ecosystem(owner, "second_opinion", "created", f"Created second-opinion packet: {record.summary_title[:80]}")
    return record


def ensure_health_education_content() -> list[HealthEducationContent]:
    records: list[HealthEducationContent] = []
    for item in EDUCATION_BLUEPRINT:
        existing = list(
            HealthEducationContent.objects.filter(title=item["title"]).order_by("id")
        )
        if existing:
            record = existing[0]
            if len(existing) > 1:
                for dup in existing[1:]:
                    for st in UserEducationState.objects.filter(content=dup):
                        if not UserEducationState.objects.filter(
                            owner=st.owner, content=record
                        ).exists():
                            st.content = record
                            st.save(update_fields=["content"])
                        else:
                            st.delete()
                    dup.delete()
            changed = False
            for field, value in item.items():
                if getattr(record, field) != value:
                    setattr(record, field, value)
                    changed = True
            if changed:
                record.save()
        else:
            record = HealthEducationContent.objects.create(**item)
        records.append(record)
    return records


def get_personalized_education(
    owner,
    *,
    query: str = "",
    content_type: str = "",
    only_recommended: bool = False,
) -> list[dict]:
    items = ensure_health_education_content()
    states = {
        st.content_id: st
        for st in UserEducationState.objects.filter(owner=owner)
    }
    profile = getattr(owner, "health_profile", None)

    keywords: dict[str, str] = {}
    if profile:
        if profile.gender and profile.gender != "male":
            keywords["womens health"] = "Relevant to your profile"
        if profile.pregnancy_status:
            keywords["pregnancy"] = "Matches your profile status"
        if profile.food_preference:
            keywords["nutrition"] = f"Matches your {profile.food_preference.replace('_', ' ')} preference"
        if profile.age is not None and profile.age >= 35:
            keywords["preventive"] = "Helpful for preventive adult care"
        for cond in profile.known_conditions.values_list("name", flat=True):
            low = cond.lower()
            for token in ("diabet", "pcos", "thyroid", "heart", "hypertension", "cholesterol", "anemia"):
                if token in low:
                    keywords[token] = f"Matches saved condition: {cond}"

    recent_report = (
        ReportAnalysis.objects.filter(owner=owner, status=ReportAnalysis.ProcessingStatus.COMPLETED)
        .prefetch_related("biomarkers")
        .order_by("-created_at")
        .first()
    )
    if recent_report:
        for bm in recent_report.biomarkers.all():
            if bm.status != "normal":
                low = bm.name.lower()
                for token in ("hba1c", "glucose", "ldl", "hdl", "cholesterol", "tsh", "thyroid", "vitamin d", "iron", "ferritin", "hemoglobin", "calcium"):
                    if token in low:
                        keywords[token] = f"Related to recent lab: {bm.name}"

    if ChildGrowthProfile.objects.filter(owner=owner).exists():
        keywords["child"] = "Helpful for your child profiles"
    if VaccinationRecord.objects.filter(owner=owner).exclude(status=VaccinationRecord.Status.COMPLETED).exists():
        keywords["vaccine"] = "Matches upcoming vaccinations"
    if SecondOpinionRequest.objects.filter(owner=owner).exists():
        keywords["second opinion"] = "Matches your second-opinion packets"

    q_low = query.strip().lower()
    t_low = content_type.strip().lower()
    results = []
    for item in items:
        if t_low and item.content_type != t_low:
            continue
        haystack = " ".join([item.title, item.summary, " ".join(item.tags), item.audience]).lower()
        if q_low and q_low not in haystack:
            continue

        reasons: list[str] = []
        tags_text = " ".join(item.tags).lower() + " " + item.audience.lower() + " " + item.title.lower()
        for kw, reason in keywords.items():
            if kw in tags_text and reason not in reasons:
                reasons.append(reason)

        is_recommended = bool(reasons)
        if only_recommended and not is_recommended:
            continue
        state = states.get(item.id)
        results.append(
            {
                "id": item.id,
                "title": item.title,
                "content_type": item.content_type,
                "audience": item.audience,
                "summary": item.summary,
                "tags": item.tags,
                "related_profile_fields": item.related_profile_fields,
                "medical_review_status": item.medical_review_status,
                "source_note": item.source_note,
                "reading_minutes": item.reading_minutes,
                "language": item.language,
                "is_recommended": is_recommended,
                "match_reasons": reasons[:2],
                "is_saved": bool(state and state.is_saved),
                "is_read": bool(state and state.is_read),
                "created_at": item.created_at,
            }
        )

    results.sort(key=lambda r: (not r["is_saved"], not r["is_recommended"], r["title"]))
    return results


def ensure_integration_boundaries() -> list[PartnerIntegrationBoundary]:
    records = []
    for item in INTEGRATION_BLUEPRINT:
        record, _created = PartnerIntegrationBoundary.objects.update_or_create(
            partner_type=item["partner_type"],
            defaults=item,
        )
        records.append(record)
    return records


def build_wearable_metric_plan(owner) -> dict:
    plans = list(WearableIntegrationPlan.objects.filter(owner=owner))
    recent = list(WearableDailySummary.objects.filter(owner=owner).order_by("-recorded_on")[:14])
    seven_days_ago = timezone.localdate() - timedelta(days=6)
    agg = WearableDailySummary.objects.filter(
        owner=owner,
        recorded_on__gte=seven_days_ago,
    ).aggregate(
        avg_steps=Avg("steps"),
        avg_sleep=Avg("sleep_hours"),
        avg_rhr=Avg("resting_heart_rate"),
        avg_spo2=Avg("spo2_percent"),
        total_active_minutes=Sum("active_minutes"),
    )
    latest_weight = (
        WearableDailySummary.objects.filter(owner=owner, weight_kg__isnull=False)
        .order_by("-recorded_on")
        .values_list("weight_kg", flat=True)
        .first()
    )

    return {
        "supported_metrics": ["steps", "sleep", "heart_rate", "oxygen", "weight", "activity"],
        "consent_scopes": ["read_daily_summary", "read_sleep_summary", "read_vitals_summary"],
        "timeline_policy": "Store daily summaries and unusual changes as timeline-ready events after consent.",
        "assistant_policy": "Use aggregated trends only; avoid raw minute-level wearable data in AI context.",
        "integration_mode": "manual_and_csv_ready",
        "connected_plans": [
            {
                "id": plan.id,
                "provider": plan.provider,
                "metrics": plan.metrics,
                "sync_frequency": plan.sync_frequency,
                "consent_scopes": plan.consent_scopes,
                "is_active": plan.is_active,
                "last_sync_status": plan.last_sync_status,
                "last_synced_at": plan.last_synced_at.isoformat() if plan.last_synced_at else None,
            }
            for plan in plans
        ],
        "weekly_averages": {
            "avg_steps": round(agg["avg_steps"]) if agg["avg_steps"] is not None else None,
            "avg_sleep_hours": round(float(agg["avg_sleep"]), 1) if agg["avg_sleep"] is not None else None,
            "avg_resting_heart_rate": round(agg["avg_rhr"]) if agg["avg_rhr"] is not None else None,
            "avg_spo2_percent": round(float(agg["avg_spo2"]), 1) if agg["avg_spo2"] is not None else None,
            "total_active_minutes": agg["total_active_minutes"] or 0,
            "latest_weight_kg": float(latest_weight) if latest_weight is not None else None,
        },
        "recent_count": len(recent),
    }


def _parse_optional_int(raw: str | None, min_val: int, max_val: int) -> int | None:
    if raw is None or not str(raw).strip():
        return None
    val = int(round(float(str(raw).strip())))
    if val < min_val or val > max_val:
        raise ValueError(f"Value {val} out of expected range ({min_val}-{max_val}).")
    return val


def _parse_optional_decimal(raw: str | None, min_val: float, max_val: float) -> Decimal | None:
    if raw is None or not str(raw).strip():
        return None
    try:
        dec = Decimal(str(raw).strip())
    except InvalidOperation as exc:
        raise ValueError(f"Invalid number: {raw}") from exc
    if dec < Decimal(str(min_val)) or dec > Decimal(str(max_val)):
        raise ValueError(f"Value {dec} out of expected range ({min_val}-{max_val}).")
    return dec


@transaction.atomic
def import_wearable_csv(owner, csv_text: str, plan: WearableIntegrationPlan | None = None) -> dict:
    if len(csv_text.encode("utf-8")) > MAX_WEARABLE_CSV_BYTES:
        raise ValueError("CSV file exceeds the 2 MB limit.")

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    if not reader.fieldnames:
        raise ValueError("CSV file appears empty or missing headers.")

    def pick(row: dict, *keys: str) -> str | None:
        normalized = {k.strip().lower(): v for k, v in row.items() if k}
        for key in keys:
            if key in normalized:
                return normalized[key]
        return None

    imported = 0
    updated = 0
    skipped = 0
    errors: list[str] = []

    for idx, row in enumerate(reader, start=2):
        if idx - 1 > MAX_WEARABLE_CSV_ROWS:
            errors.append(f"Stopped at {MAX_WEARABLE_CSV_ROWS} rows to keep imports fast.")
            break
        raw_date = (pick(row, "date", "recorded_on", "day") or "").strip()
        if not raw_date:
            skipped += 1
            continue
        try:
            recorded_on = date.fromisoformat(raw_date)
            defaults = {
                "plan": plan,
                "steps": _parse_optional_int(pick(row, "steps", "step_count"), 0, 200000),
                "sleep_hours": _parse_optional_decimal(pick(row, "sleep_hours", "sleep"), 0, 24),
                "resting_heart_rate": _parse_optional_int(
                    pick(row, "resting_heart_rate", "heart_rate", "hr", "rhr"),
                    25,
                    240,
                ),
                "spo2_percent": _parse_optional_decimal(
                    pick(row, "spo2_percent", "spo2", "oxygen"),
                    50,
                    100,
                ),
                "weight_kg": _parse_optional_decimal(pick(row, "weight_kg", "weight"), 1, 350),
                "active_minutes": _parse_optional_int(pick(row, "active_minutes", "activity_minutes"), 0, 1440),
            }
            if all(v is None for k, v in defaults.items() if k != "plan"):
                skipped += 1
                continue

            obj, created = WearableDailySummary.objects.update_or_create(
                owner=owner,
                recorded_on=recorded_on,
                source=WearableDailySummary.Source.CSV_IMPORT,
                defaults=defaults,
            )
            if created:
                imported += 1
            else:
                updated += 1
            sync_wearable_timeline(obj)
        except Exception as exc:
            errors.append(f"Row {idx}: {exc}")

    if plan and (imported or updated):
        plan.last_sync_status = "csv_synced"
        plan.last_synced_at = timezone.now()
        plan.save(update_fields=["last_sync_status", "last_synced_at", "updated_at"])

    audit_ecosystem(
        owner,
        "wearables",
        "csv_imported",
        f"Imported {imported} and updated {updated} wearable daily summaries.",
    )
    return {
        "imported": imported,
        "updated": updated,
        "skipped": skipped,
        "errors": errors[:10],
    }


def sync_wearable_timeline(summary: WearableDailySummary) -> None:
    parts = []
    if summary.steps is not None:
        parts.append(f"{summary.steps:,} steps")
    if summary.sleep_hours is not None:
        parts.append(f"{summary.sleep_hours}h sleep")
    if summary.resting_heart_rate is not None:
        parts.append(f"{summary.resting_heart_rate} bpm HR")
    if summary.spo2_percent is not None:
        parts.append(f"{summary.spo2_percent}% SpO2")
    sync_timeline_entry(
        summary.owner,
        source_type="wearable_summary",
        source_id=summary.id,
        event_type=TimelineEvent.EventType.WEARABLE,
        title="Daily Wearable Summary",
        summary=", ".join(parts) or "Activity reading recorded.",
        event_date=summary.recorded_on,
        tags=["wearable", summary.source],
        metadata={
            "steps": summary.steps,
            "sleep_hours": float(summary.sleep_hours) if summary.sleep_hours is not None else None,
            "resting_heart_rate": summary.resting_heart_rate,
            "spo2_percent": float(summary.spo2_percent) if summary.spo2_percent is not None else None,
            "source": summary.source,
        },
    )


def build_preventive_overview(owner) -> dict:
    today = timezone.localdate()
    in_30_days = today + timedelta(days=30)
    now = timezone.now()

    vaccines = list(VaccinationRecord.objects.filter(owner=owner))
    overdue_vaccines = [
        v for v in vaccines
        if v.status != VaccinationRecord.Status.COMPLETED
        and v.status != VaccinationRecord.Status.SKIPPED
        and v.next_due_on
        and v.next_due_on < today
    ]
    due_soon_vaccines = [
        v for v in vaccines
        if v.status not in {VaccinationRecord.Status.COMPLETED, VaccinationRecord.Status.SKIPPED}
        and v.next_due_on
        and today <= v.next_due_on <= in_30_days
    ]

    upcoming_appointments = list(
        Appointment.objects.filter(
            owner=owner,
            status=Appointment.Status.UPCOMING,
            appointment_at__gte=now - timedelta(hours=1),
            appointment_at__lte=now + timedelta(days=30),
        ).order_by("appointment_at")[:5]
    )

    checklist: list[dict] = []

    if overdue_vaccines:
        checklist.append(
            {
                "id": "overdue_vaccines",
                "tone": "attention",
                "title": f"{len(overdue_vaccines)} overdue vaccination(s)",
                "detail": f"Check catch-up timing with your doctor for: {', '.join(v.vaccine_name for v in overdue_vaccines[:3])}.",
                "href": "/care?tab=vaccinations",
                "cta": "Review vaccines",
            }
        )
    elif due_soon_vaccines:
        checklist.append(
            {
                "id": "due_vaccines",
                "tone": "info",
                "title": f"{len(due_soon_vaccines)} vaccine dose(s) due within 30 days",
                "detail": ", ".join(f"{v.vaccine_name} ({v.next_due_on.isoformat()})" for v in due_soon_vaccines[:3]),
                "href": "/care?tab=vaccinations",
                "cta": "Open tracker",
            }
        )
    else:
        checklist.append(
            {
                "id": "vaccines_ok",
                "tone": "success",
                "title": "Vaccination schedule looks calm",
                "detail": f"{len(vaccines)} record(s) tracked. Keep certificates linked to your Medical Vault.",
                "href": "/care?tab=vaccinations",
                "cta": "Manage vaccines",
            }
        )

    if upcoming_appointments:
        next_appt = upcoming_appointments[0]
        checklist.append(
            {
                "id": "upcoming_appt",
                "tone": "info",
                "title": f"Next visit: {next_appt.title}",
                "detail": f"{next_appt.appointment_at.strftime('%b %d, %Y')}{f' · {next_appt.doctor_name}' if next_appt.doctor_name else ''}",
                "href": "/care?tab=appointments",
                "cta": "Prepare questions",
            }
        )
    else:
        checklist.append(
            {
                "id": "no_appt",
                "tone": "neutral",
                "title": "No upcoming doctor appointments logged",
                "detail": "Add routine checkups to link your Doctor Summary and prepared questions.",
                "href": "/care?tab=appointments",
                "cta": "Add appointment",
            }
        )

    latest_report = (
        ReportAnalysis.objects.filter(owner=owner, status=ReportAnalysis.ProcessingStatus.COMPLETED)
        .select_related("document")
        .order_by("-document__source_date", "-created_at")
        .first()
    )
    if not latest_report:
        checklist.append(
            {
                "id": "first_report",
                "tone": "neutral",
                "title": "Upload a baseline lab report",
                "detail": "Adding a blood panel helps unlock biomarker trends and preventive prompts.",
                "href": "/reports",
                "cta": "Open Reports",
            }
        )
    else:
        report_date = latest_report.document.source_date or latest_report.created_at.date()
        if (today - report_date).days > 365:
            checklist.append(
                {
                    "id": "stale_labs",
                    "tone": "attention",
                    "title": "Last lab report is over 12 months old",
                    "detail": "Ask your doctor if an annual preventive checkup is right for you.",
                    "href": "/reports",
                    "cta": "Review reports",
                }
            )
        else:
            checklist.append(
                {
                    "id": "recent_labs",
                    "tone": "success",
                    "title": "Lab history is up to date",
                    "detail": f"Latest report dated {report_date.isoformat()}.",
                    "href": "/trends",
                    "cta": "View trends",
                }
            )

    profile = getattr(owner, "health_profile", None)
    if not profile or not profile.privacy_consent:
        checklist.append(
            {
                "id": "profile_consent",
                "tone": "attention",
                "title": "Complete your Personal Health Profile & consent",
                "detail": "Allergies and conditions help personalize preventive and safety prompts.",
                "href": "/profile",
                "cta": "Open Profile",
            }
        )

    policies_count = InsurancePolicy.objects.filter(owner=owner).count()
    emergency_ins_count = InsurancePolicy.objects.filter(owner=owner, share_in_emergency=True).count()
    if policies_count == 0:
        checklist.append(
            {
                "id": "insurance_none",
                "tone": "neutral",
                "title": "Add health insurance details for quick access",
                "detail": "Keep policy numbers and claim phone numbers ready alongside Vault documents.",
                "href": "/care?tab=insurance",
                "cta": "Add policy",
            }
        )
    elif emergency_ins_count == 0:
        checklist.append(
            {
                "id": "insurance_emergency",
                "tone": "neutral",
                "title": "Insurance kept private from Emergency QR",
                "detail": f"{policies_count} policy(s) saved. Opt in on any policy if you want emergency claim contact shown.",
                "href": "/care?tab=insurance",
                "cta": "Review sharing",
            }
        )

    recommended_edu = get_personalized_education(owner, only_recommended=True)[:3]
    if not recommended_edu:
        recommended_edu = get_personalized_education(owner)[:3]

    return {
        "checklist": checklist,
        "counts": {
            "vaccinations": len(vaccines),
            "overdue_vaccines": len(overdue_vaccines),
            "due_soon_vaccines": len(due_soon_vaccines),
            "upcoming_appointments": len(upcoming_appointments),
            "insurance_policies": policies_count,
            "emergency_insurance_shared": emergency_ins_count,
            "second_opinions": SecondOpinionRequest.objects.filter(owner=owner).count(),
            "womens_health_records": WomensHealthRecord.objects.filter(owner=owner).count(),
            "child_profiles": ChildGrowthProfile.objects.filter(owner=owner).count(),
            "wearable_summaries": WearableDailySummary.objects.filter(owner=owner).count(),
        },
        "recommended_education": recommended_edu,
        "safety_note": "Preventive prompts are educational reminders for discussion with a qualified clinician.",
    }


def build_live_ecosystem_status(owner) -> dict:
    roadmap = ensure_roadmap(owner)
    counts = {
        "vaccination": VaccinationRecord.objects.filter(owner=owner).count(),
        "appointments": Appointment.objects.filter(owner=owner).count(),
        "womens_health": WomensHealthRecord.objects.filter(owner=owner).count(),
        "child_growth": ChildGrowthProfile.objects.filter(owner=owner).count(),
        "insurance": InsurancePolicy.objects.filter(owner=owner).count(),
        "vault_expansion": MedicalDocument.objects.filter(owner=owner, is_deleted=False).count(),
        "second_opinion": SecondOpinionRequest.objects.filter(owner=owner).count(),
        "education": HealthEducationContent.objects.count(),
        "wearables": WearableDailySummary.objects.filter(owner=owner).count(),
        "hospitals": PartnerConnection.objects.filter(owner=owner, partner_type="hospital").count(),
        "pharmacy": PartnerConnection.objects.filter(owner=owner, partner_type="pharmacy").count(),
        "nutrition": 0,
        "fitness": 0,
        "mental_wellness": 0,
        "preventive": 0,
    }
    try:
        from daily_health.models import JournalEntry, LifestylePlan

        counts["nutrition"] = LifestylePlan.objects.filter(owner=owner, plan_type="diet").count()
        counts["fitness"] = LifestylePlan.objects.filter(owner=owner, plan_type="exercise").count()
        counts["mental_wellness"] = JournalEntry.objects.filter(owner=owner).count()
    except Exception:
        pass

    href_map = {
        "vaccination": "/care?tab=vaccinations",
        "appointments": "/care?tab=appointments",
        "womens_health": "/care?tab=womens-health",
        "child_growth": "/family",
        "insurance": "/care?tab=insurance",
        "vault_expansion": "/documents",
        "second_opinion": "/care?tab=second-opinion",
        "education": "/care?tab=education",
        "wearables": "/care?tab=wearables",
        "hospitals": "/admin/future-scope",
        "pharmacy": "/admin/future-scope",
        "nutrition": "/daily",
        "fitness": "/daily",
        "mental_wellness": "/daily",
        "preventive": "/care",
    }

    return {
        "modules": [
            {
                "module_key": item.module_key,
                "priority": item.priority,
                "status": item.status,
                "user_value": item.user_value,
                "record_count": counts.get(item.module_key, 0),
                "href": href_map.get(item.module_key, "/care"),
                "release_notes": item.release_notes,
                "timeline_event_types": item.timeline_event_types,
            }
            for item in roadmap
        ]
    }
