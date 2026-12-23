from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from django.db import transaction
from django.utils import timezone
from pydantic import BaseModel, Field

from ai_services.gemini_client import (
    GeminiServiceError,
    build_patient_context,
    generate_structured,
)
from ai_services.gemini_config import GEMINI_MODULES
from documents.models import MedicalDocument
from health_profiles.models import Allergy
from health_trends.models import TimelineEvent

from .models import (
    Medication,
    MedicationSchedule,
    MedicationWarning,
    PrescriptionAnalysis,
)


PROMPT_VERSION = "prescription-analysis-v3-gemini"

SYSTEM_INSTRUCTION = (
    "You are MedClaro's clinical prescription extraction and patient-safety engine. "
    "Extract ONLY medications actually written in the attached prescription document. "
    "Never invent prescriptions, alter a doctor's prescribed dose, or diagnose a disease. "
    "Write warm, crystal-clear, actionable educational explanations and frame warnings "
    "and interactions as review prompts for a qualified clinician or pharmacist."
)

PENICILLIN_CLASS_TERMS = ("amoxicillin", "ampicillin", "penicillin", "co-amoxiclav", "augmentin")

BENIGN_DRIVING_PHRASES = (
    "non-drowsy",
    "non drowsy",
    "no restriction",
    "no usual",
    "usually safe",
    "does not usually affect",
    "minimal effect",
    "unlikely to affect",
    "none expected",
    "not expected to impair",
)

BENIGN_ALCOHOL_PHRASES = (
    "no known restriction",
    "no restriction",
    "none expected",
    "no major interaction",
)

FOOD_RELATION_LABELS = {
    "before_food": "Before food",
    "with_food": "With food",
    "after_food": "After food",
    "empty_stomach": "Empty stomach",
    "any": "Any time",
}


class ExtractedScheduleSchema(BaseModel):
    dosage: str = ""
    frequency: str = ""
    duration: str = Field(default="", description="e.g. '5 days', '30 days', '8 weeks', or 'Ongoing'.")
    food_relation: Literal["before_food", "with_food", "after_food", "empty_stomach", "any"] = "any"
    timing: list[str] = Field(
        default_factory=list,
        description="Subset of: morning, afternoon, evening, night, as_needed.",
    )
    instructions: str = ""
    missed_dose_note: str = Field(
        default="",
        description="Short safe guidance on what to do if a dose is missed (never advise doubling up).",
    )


class ExtractedMedicationSchema(BaseModel):
    brand_name: str
    active_ingredient: str = ""
    strength: str = ""
    route: Literal["oral", "topical", "injection", "inhalation", "other"] = "oral"
    purpose: str = ""
    usage_guidance: str = ""
    side_effects: list[str] = Field(default_factory=list)
    food_warnings: list[str] = Field(default_factory=list)
    alcohol_warning: str = ""
    driving_warning: str = ""
    pregnancy_breastfeeding_note: str = ""
    schedule: ExtractedScheduleSchema


class ExtractedInteractionSchema(BaseModel):
    severity: Literal["info", "low", "moderate", "high", "critical"] = "info"
    title: str
    message: str
    action_prompt: str = "Review all medicines and supplements with your doctor or pharmacist."


class PrescriptionExtractionSchema(BaseModel):
    prescribed_by: str = ""
    prescription_date: str | None = Field(
        default=None,
        description="ISO date YYYY-MM-DD printed on the prescription, or null if not visible.",
    )
    summary: str = Field(
        default="",
        description="2 plain-English sentences summarizing what this prescription treats, total duration, and key safety takeaway.",
    )
    doctor_questions: list[str] = Field(
        default_factory=list,
        description="3-4 specific, practical questions for the prescribing doctor or pharmacist.",
    )
    safety_review_notes: list[str] = Field(default_factory=list)
    medications: list[ExtractedMedicationSchema] = Field(default_factory=list)
    interactions: list[ExtractedInteractionSchema] = Field(default_factory=list)


VALID_ROUTES = {choice.value for choice in Medication.Route}
VALID_SEVERITIES = {choice.value for choice in MedicationWarning.Severity}


def run_prescription_analysis(document: MedicalDocument, owner) -> PrescriptionAnalysis:
    analysis = PrescriptionAnalysis.objects.create(
        owner=owner,
        document=document,
        status=PrescriptionAnalysis.ProcessingStatus.PROCESSING,
        model_name=GEMINI_MODULES["prescription"].model,
        prompt_version=PROMPT_VERSION,
        source_document_reference=document.original_filename,
    )

    patient_context = build_patient_context(owner)
    prompt = _build_prompt(document, patient_context)

    try:
        extracted, model_name = generate_structured(
            module_name="prescription",
            document=document,
            prompt=prompt,
            schema=PrescriptionExtractionSchema,
            system_instruction=SYSTEM_INSTRUCTION,
        )
    except GeminiServiceError as exc:
        _mark_analysis_failed(analysis, str(exc))
        raise

    return _persist_prescription_analysis(analysis, extracted, model_name)


@transaction.atomic
def _persist_prescription_analysis(
    analysis: PrescriptionAnalysis,
    extracted: PrescriptionExtractionSchema,
    model_name: str,
) -> PrescriptionAnalysis:
    if not extracted.medications:
        message = (
            "No medications could be extracted from this prescription. "
            "Check that the file is a clear, readable prescription."
        )
        _mark_analysis_failed(analysis, message)
        raise GeminiServiceError(message)

    today = timezone.now().date()
    parsed_date = _parse_iso_date(extracted.prescription_date)
    prescription_date = analysis.document.source_date or parsed_date or today
    expiry_date = prescription_date + timedelta(days=30)

    analysis.model_name = model_name
    analysis.prescribed_by = (extracted.prescribed_by or "Clinician on prescription").strip()[:160]
    analysis.prescription_date = prescription_date
    analysis.expiry_date = expiry_date
    analysis.is_expired = expiry_date < today
    analysis.summary = (
        extracted.summary.strip()
        or f"Extracted {len(extracted.medications)} medication(s) from {analysis.source_document_reference}."
    )
    analysis.failure_reason = ""
    analysis.completed_at = timezone.now()
    analysis.status = PrescriptionAnalysis.ProcessingStatus.COMPLETED
    analysis.save()

    analysis.medications.all().delete()
    analysis.medication_warnings.all().delete()

    daily_schedule: dict[str, list[dict]] = {
        "morning": [],
        "afternoon": [],
        "evening": [],
        "night": [],
        "as_needed": [],
    }

    for index, item in enumerate(extracted.medications, start=1):
        brand_name = item.brand_name.strip()[:160]
        active_ingredient = (item.active_ingredient.strip() or brand_name)[:160]
        route = item.route.lower().strip()
        if route not in VALID_ROUTES:
            route = Medication.Route.ORAL

        food_relation = item.schedule.food_relation if item.schedule.food_relation in FOOD_RELATION_LABELS else "any"
        duration = item.schedule.duration.strip()[:80]
        missed_dose_note = (
            item.schedule.missed_dose_note.strip()
            or "If you miss a dose, take it when you remember unless it is close to the next scheduled dose. Never double up."
        )
        normalized_timing = _normalize_timing(item.schedule.timing, item.schedule.frequency)

        medication = Medication.objects.create(
            owner=analysis.owner,
            analysis=analysis,
            brand_name=brand_name,
            active_ingredient=active_ingredient,
            strength=item.strength.strip()[:80],
            route=route,
            purpose=item.purpose.strip()[:240],
            usage_guidance=item.usage_guidance.strip(),
            side_effects=_clean_str_list(item.side_effects),
            food_warnings=_clean_str_list(item.food_warnings),
            alcohol_warning=item.alcohol_warning.strip()[:240],
            driving_warning=item.driving_warning.strip()[:240],
            pregnancy_breastfeeding_note=(
                item.pregnancy_breastfeeding_note.strip()
                or "Ask a clinician before use during pregnancy or breastfeeding."
            ),
            duplicate_key=_normalize_duplicate_key(active_ingredient),
            sort_order=index,
        )
        dosage = (item.schedule.dosage.strip() or "As prescribed")[:120]
        MedicationSchedule.objects.create(
            medication=medication,
            dosage=dosage,
            frequency=(item.schedule.frequency.strip() or "As directed by doctor")[:160],
            timing=normalized_timing,
            start_date=prescription_date,
            end_date=expiry_date,
            reminder_status=MedicationSchedule.ReminderStatus.PLANNED,
            notification_plan={
                "enabled": False,
                "channels": [],
                "timezone": "user_profile_or_device",
                "planning_note": "Notification delivery is planned for a later phase.",
                "duration": duration,
                "food_relation": food_relation,
                "food_relation_label": FOOD_RELATION_LABELS[food_relation],
                "missed_dose_note": missed_dose_note,
            },
            instructions=(item.schedule.instructions.strip() or item.usage_guidance.strip()),
        )

        for slot in normalized_timing:
            daily_schedule[slot].append(
                {
                    "medication_id": medication.id,
                    "brand_name": brand_name,
                    "strength": medication.strength,
                    "dosage": dosage,
                    "food_relation_label": FOOD_RELATION_LABELS[food_relation],
                    "duration": duration,
                }
            )

        _create_actionable_common_warnings(analysis, medication, item)

    _create_duplicate_warnings(analysis)
    _create_interaction_warnings(analysis, extracted.interactions)
    allergy_matches = _create_allergy_warnings(analysis)

    if analysis.is_expired:
        MedicationWarning.objects.create(
            analysis=analysis,
            warning_type=MedicationWarning.WarningType.EXPIRED,
            severity=MedicationWarning.Severity.MODERATE,
            title="Prescription may be expired",
            message=(
                f"This prescription is dated {prescription_date.isoformat()}, "
                "which is older than the default 30-day review window."
            ),
            action_prompt="Confirm with your doctor before using or refilling medicines from this prescription.",
        )

    allergy_check_summary = _build_allergy_summary(analysis.owner, allergy_matches)
    doctor_questions = _build_doctor_questions(
        extracted.doctor_questions,
        allergy_matches,
        analysis.is_expired,
    )

    high_risk = analysis.medication_warnings.filter(
        severity__in=[
            MedicationWarning.Severity.HIGH,
            MedicationWarning.Severity.CRITICAL,
        ]
    ).exists()
    analysis.safety_review_required = high_risk
    analysis.safety_review_notes = _safety_notes(
        analysis,
        _clean_str_list(extracted.safety_review_notes),
    )
    analysis.analysis_payload = {
        "schema_version": "2026-12-23-v3",
        "source": "gemini_live",
        "model": model_name,
        "prompt_version": PROMPT_VERSION,
        "source_document_id": analysis.document_id,
        "source_document_filename": analysis.source_document_reference,
        "extracted_medication_count": len(extracted.medications),
        "parsed_prescription_date": parsed_date.isoformat() if parsed_date else None,
        "allergy_check_summary": allergy_check_summary,
        "allergy_match_count": len(allergy_matches),
        "doctor_questions": doctor_questions,
        "daily_schedule": daily_schedule,
        "interaction_severity_categories": ["info", "low", "moderate", "high", "critical"],
    }
    analysis.warnings = [
        {
            "type": warning.warning_type,
            "severity": warning.severity,
            "title": warning.title,
            "message": warning.message,
        }
        for warning in analysis.medication_warnings.all()
    ]
    analysis.save(
        update_fields=[
            "safety_review_required",
            "safety_review_notes",
            "analysis_payload",
            "warnings",
            "updated_at",
        ]
    )

    analysis.document.status = MedicalDocument.ProcessingStatus.ANALYZED
    analysis.document.failure_reason = ""
    analysis.document.analysis_handoff = {
        **analysis.document.analysis_handoff,
        "ready_for": "prescription_analysis",
        "status": "analyzed",
        "source": "gemini_live",
        "latest_prescription_analysis_id": analysis.id,
    }
    analysis.document.save(
        update_fields=["status", "failure_reason", "analysis_handoff", "updated_at"]
    )
    _upsert_timeline_event(analysis)
    return analysis


def _mark_analysis_failed(analysis: PrescriptionAnalysis, reason: str) -> None:
    analysis.status = PrescriptionAnalysis.ProcessingStatus.FAILED
    analysis.failure_reason = reason
    analysis.save(update_fields=["status", "failure_reason", "updated_at"])

    analysis.document.status = MedicalDocument.ProcessingStatus.FAILED
    analysis.document.failure_reason = reason
    analysis.document.analysis_handoff = {
        **analysis.document.analysis_handoff,
        "ready_for": "prescription_analysis",
        "status": "failed",
        "latest_prescription_analysis_id": analysis.id,
    }
    analysis.document.save(
        update_fields=["status", "failure_reason", "analysis_handoff", "updated_at"]
    )


def _build_prompt(document: MedicalDocument, patient_context: str) -> str:
    source_date = document.source_date.isoformat() if document.source_date else "Unknown"
    return (
        f"Analyze the attached medical prescription document.\n"
        f"Document title: {document.title}\n"
        f"Filename: {document.original_filename}\n"
        f"Recorded source date: {source_date}\n\n"
        f"Patient profile context (use for safety notes and personalization):\n"
        f"{patient_context}\n\n"
        "Instructions:\n"
        "1. Extract the prescribing doctor's name (`prescribed_by`) and the prescription date in YYYY-MM-DD (`prescription_date`, or null if unclear).\n"
        "2. Write `summary`: 2 warm, plain-English sentences explaining what this prescription is for, overall duration, and the most important safety takeaway.\n"
        "3. Extract EVERY medication written in the prescription with `brand_name`, generic `active_ingredient`, `strength`, `route`, `purpose`, `usage_guidance`, `side_effects`, `food_warnings`, `alcohol_warning`, `driving_warning`, `pregnancy_breastfeeding_note`, and `schedule` (`dosage`, `frequency`, `duration`, `food_relation`, `timing`, `instructions`, `missed_dose_note`).\n"
        "4. For `schedule.timing`, use only values from: morning, afternoon, evening, night, as_needed (mapped accurately from the prescription text).\n"
        "5. In `interactions`, include any clinically meaningful drug-drug interactions between these medications (or a single `info` entry if no major interactions are expected).\n"
        "6. Write 3-4 specific `doctor_questions` tied to the actual medicines, patient conditions, or allergies.\n"
        "7. Keep `purpose`, `alcohol_warning`, and `driving_warning` under 220 characters each."
    )


def _create_actionable_common_warnings(
    analysis: PrescriptionAnalysis,
    medication: Medication,
    item: ExtractedMedicationSchema,
) -> None:
    alcohol_text = item.alcohol_warning.strip()
    if alcohol_text and not _is_benign_note(alcohol_text, BENIGN_ALCOHOL_PHRASES):
        MedicationWarning.objects.create(
            analysis=analysis,
            medication=medication,
            warning_type=MedicationWarning.WarningType.ALCOHOL,
            severity=MedicationWarning.Severity.LOW,
            title=f"Alcohol caution for {medication.brand_name}"[:180],
            message=alcohol_text,
            action_prompt="Ask a pharmacist or doctor if alcohol is safe with this medicine.",
        )

    driving_text = item.driving_warning.strip()
    if driving_text and not _is_benign_note(driving_text, BENIGN_DRIVING_PHRASES):
        MedicationWarning.objects.create(
            analysis=analysis,
            medication=medication,
            warning_type=MedicationWarning.WarningType.DRIVING,
            severity=MedicationWarning.Severity.LOW,
            title=f"Driving caution for {medication.brand_name}"[:180],
            message=driving_text,
            action_prompt="Avoid driving until you know how this medicine affects your alertness.",
        )


def _create_duplicate_warnings(analysis: PrescriptionAnalysis) -> None:
    seen: dict[str, Medication] = {}
    for medication in analysis.medications.all():
        if not medication.duplicate_key:
            continue
        if medication.duplicate_key in seen:
            MedicationWarning.objects.create(
                analysis=analysis,
                medication=medication,
                warning_type=MedicationWarning.WarningType.DUPLICATE,
                severity=MedicationWarning.Severity.HIGH,
                title="Possible duplicate medicine",
                message=(
                    f"{medication.brand_name} may duplicate active ingredient "
                    f"{seen[medication.duplicate_key].brand_name}."
                ),
                action_prompt="Confirm duplicate therapy with a clinician before taking both.",
            )
        else:
            seen[medication.duplicate_key] = medication


def _create_interaction_warnings(
    analysis: PrescriptionAnalysis,
    interactions: list[ExtractedInteractionSchema],
) -> None:
    for interaction in interactions:
        severity = interaction.severity.lower().strip()
        if severity not in VALID_SEVERITIES:
            severity = MedicationWarning.Severity.INFO
        if not interaction.title.strip() or not interaction.message.strip():
            continue
        MedicationWarning.objects.create(
            analysis=analysis,
            warning_type=MedicationWarning.WarningType.INTERACTION,
            severity=severity,
            title=interaction.title.strip()[:180],
            message=interaction.message.strip(),
            action_prompt=(
                interaction.action_prompt.strip()[:240]
                or "Review all medicines and supplements with your doctor or pharmacist."
            ),
        )


def _create_allergy_warnings(analysis: PrescriptionAnalysis) -> list[str]:
    profile = getattr(analysis.owner, "health_profile", None)
    if not profile:
        return []

    allergy_names = [
        allergy.name.strip().lower()
        for allergy in Allergy.objects.filter(profile=profile)
        if allergy.name.strip()
    ]
    if not allergy_names:
        return []

    matches: list[str] = []
    for medication in analysis.medications.all():
        haystack = f"{medication.active_ingredient} {medication.brand_name}".lower()
        matched = None
        for allergy in allergy_names:
            if allergy in haystack or (
                medication.active_ingredient
                and medication.active_ingredient.lower() in allergy
            ):
                matched = allergy
                break
            if allergy in PENICILLIN_CLASS_TERMS and any(
                term in haystack for term in PENICILLIN_CLASS_TERMS
            ):
                matched = allergy
                break

        if matched:
            matches.append(f"{medication.brand_name} ({matched})")
            MedicationWarning.objects.create(
                analysis=analysis,
                medication=medication,
                warning_type=MedicationWarning.WarningType.ALLERGY,
                severity=MedicationWarning.Severity.CRITICAL,
                title=f"Possible allergy match for {medication.brand_name}"[:180],
                message=(
                    f"Your profile includes an allergy ('{matched}') that may match "
                    f"{medication.brand_name} ({medication.active_ingredient})."
                ),
                action_prompt="Do not start this medicine until a clinician confirms it is safe.",
            )
    return matches


def _build_allergy_summary(owner, matches: list[str]) -> str:
    profile = getattr(owner, "health_profile", None)
    if not profile or not Allergy.objects.filter(profile=profile).exists():
        return "No allergies recorded in your profile yet — add allergies to enable automatic checks."
    if matches:
        return f"Urgent check: possible allergy match for {', '.join(matches)}."
    return "No matches found against the allergies saved in your profile."


def _build_doctor_questions(
    ai_questions: list[str],
    allergy_matches: list[str],
    is_expired: bool,
) -> list[str]:
    questions = _clean_str_list(ai_questions)
    if allergy_matches:
        allergy_q = (
            f"Given my recorded allergy match ({', '.join(allergy_matches)}), "
            "what safer alternative should I take instead?"
        )
        questions.insert(0, allergy_q)
    if is_expired:
        expired_q = (
            "This prescription is older than 30 days — should I still continue or get a renewed prescription?"
        )
        questions.append(expired_q)
    return questions[:6]


def _normalize_timing(raw_timing: list[str], frequency: str) -> list[str]:
    valid_slots = ("morning", "afternoon", "evening", "night", "as_needed")
    normalized: list[str] = []
    for slot in raw_timing:
        s = str(slot).strip().lower().replace(" ", "_").replace("-", "_")
        if s in ("bedtime", "before_bed", "dinner"):
            s = "night"
        elif s in ("breakfast", "am"):
            s = "morning"
        elif s in ("lunch", "noon", "midday"):
            s = "afternoon"
        elif s in ("prn", "sos", "when_needed", "if_needed"):
            s = "as_needed"
        if s in valid_slots and s not in normalized:
            normalized.append(s)

    if not normalized:
        freq_low = (frequency or "").lower()
        if "needed" in freq_low or "prn" in freq_low or "sos" in freq_low:
            return ["as_needed"]
        if "twice" in freq_low or "2" in freq_low:
            return ["morning", "night"]
        if "thrice" in freq_low or "three" in freq_low or "3" in freq_low:
            return ["morning", "afternoon", "night"]
        if "night" in freq_low or "bedtime" in freq_low:
            return ["night"]
        return ["morning"]

    return normalized


def _is_benign_note(text: str, phrases: tuple[str, ...]) -> bool:
    low = text.lower()
    return any(phrase in low for phrase in phrases)


def _safety_notes(analysis: PrescriptionAnalysis, extra_notes: list[str]) -> list[str]:
    notes = [
        "Medication guidance is educational and does not replace a clinician or pharmacist.",
        "Warnings are framed as review prompts, not final safety decisions.",
    ]
    if analysis.safety_review_required:
        notes.append("High-risk medication warning triggered safety review metadata.")
    for note in extra_notes:
        if note not in notes:
            notes.append(note)
    return notes


def _upsert_timeline_event(analysis: PrescriptionAnalysis) -> None:
    event_date = analysis.prescription_date or analysis.created_at.date()
    TimelineEvent.objects.update_or_create(
        owner=analysis.owner,
        source_type="prescription_analysis",
        source_id=analysis.id,
        event_type=TimelineEvent.EventType.PRESCRIPTION,
        defaults={
            "title": analysis.document.title,
            "summary": (
                f"{analysis.medications.count()} medicines extracted; "
                f"{analysis.medication_warnings.count()} safety notes."
            ),
            "event_date": event_date,
            "tags": [
                "prescription",
                *list(analysis.medications.values_list("brand_name", flat=True)),
                *list(analysis.medications.values_list("active_ingredient", flat=True)),
            ],
            "metadata": {
                "document_id": analysis.document_id,
                "medication_count": analysis.medications.count(),
                "warning_count": analysis.medication_warnings.count(),
                "is_expired": analysis.is_expired,
            },
        },
    )


def _parse_iso_date(raw_date: str | None) -> date | None:
    if not raw_date:
        return None
    try:
        return date.fromisoformat(raw_date.strip()[:10])
    except ValueError:
        return None


def _normalize_duplicate_key(value: str) -> str:
    return "".join(character for character in value.lower() if character.isalnum())


def _clean_str_list(items: list[str]) -> list[str]:
    return [item.strip() for item in items if isinstance(item, str) and item.strip()]
