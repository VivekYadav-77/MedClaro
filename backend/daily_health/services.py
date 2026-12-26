from __future__ import annotations

import json
import logging

from django.db.models import Q
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from ai_services.gemini_config import GEMINI_MODULES
from health_profiles.models import HealthProfile
from health_trends.models import TimelineEvent, TrendInsight
from medication_intelligence.models import Medication
from report_analysis.models import ReportAnalysis

from .models import JournalEntry, LifestylePlan, SymptomLog


logger = logging.getLogger(__name__)
PROMPT_VERSION = "lifestyle-planner-v2-gemini"
URGENT_SYMPTOMS = {"chest pain", "trouble breathing", "fainting", "severe allergic reaction"}

PLAN_SYSTEM_INSTRUCTION = (
    "You are MedClaro's practical, conservative lifestyle planner. "
    "Generate a personalized educational diet or exercise plan grounded directly in the user's "
    "profile (age, weight, height, food preference, location, allergies, conditions), newest lab "
    "results, active medicines, and recent symptoms/journal. "
    "Rules:\n"
    "1. STRICTLY respect allergies and dietary preferences (e.g., if vegetarian, zero meat/fish/egg; "
    "if allergic to peanuts, never suggest peanuts/peanut butter).\n"
    "2. Reference the user's actual abnormal lab markers, conditions, or medications naturally.\n"
    "3. Keep every bullet short, specific, and practical — avoid vague filler like 'eat a balanced diet'.\n"
    "4. Never diagnose, prescribe, or suggest extreme diets or high-intensity exercise without clinician clearance."
)


class LifestylePlanSchema(BaseModel):
    title: str = Field(description="Short, warm, personalized title (under 60 chars).")
    summary: str = Field(description="1-2 plain-English sentences referencing the user's real goals/markers.")
    recommendations: list[str] = Field(description="4-6 specific, actionable recommendations.")
    restrictions: list[str] = Field(description="2-4 clear things to avoid based on allergies, meds, or symptoms.")
    doctor_consultation_prompts: list[str] = Field(description="2-3 specific questions to confirm with a doctor.")
    safety_notes: list[str] = Field(description="2 concise non-diagnostic safety reminders.")


def apply_symptom_safety(symptom_log: SymptomLog) -> SymptomLog:
    flags = []
    lowered = symptom_log.symptom.lower()
    if symptom_log.severity in {SymptomLog.Severity.SEVERE, SymptomLog.Severity.CRITICAL}:
        flags.append("Severe symptoms should be reviewed with a clinician.")
    if any(term in lowered for term in URGENT_SYMPTOMS):
        flags.append("Urgent symptom keyword detected; seek timely medical help.")
    if symptom_log.pain_level is not None and symptom_log.pain_level >= 8:
        flags.append("High pain score should not be self-managed without medical guidance.")

    symptom_log.doctor_consultation_recommended = bool(flags)
    symptom_log.safety_notes = flags
    symptom_log.save(update_fields=["doctor_consultation_recommended", "safety_notes", "updated_at"])
    upsert_symptom_timeline(symptom_log)
    return symptom_log


def upsert_symptom_timeline(symptom_log: SymptomLog) -> None:
    TimelineEvent.objects.update_or_create(
        owner=symptom_log.owner,
        source_type="symptom_log",
        source_id=symptom_log.id,
        event_type=TimelineEvent.EventType.SYMPTOM,
        defaults={
            "title": symptom_log.symptom,
            "summary": f"{symptom_log.severity} symptom logged. {symptom_log.notes[:120]}",
            "event_date": symptom_log.started_at.date(),
            "tags": ["symptom", symptom_log.symptom, symptom_log.severity, *symptom_log.triggers],
            "metadata": {
                "pain_level": symptom_log.pain_level,
                "doctor_consultation_recommended": symptom_log.doctor_consultation_recommended,
            },
        },
    )


def upsert_journal_timeline(entry: JournalEntry) -> None:
    TimelineEvent.objects.update_or_create(
        owner=entry.owner,
        source_type="journal_entry",
        source_id=entry.id,
        event_type=TimelineEvent.EventType.JOURNAL,
        defaults={
            "title": entry.title or "Daily health journal",
            "summary": _journal_summary(entry),
            "event_date": entry.entry_date,
            "tags": ["journal", *entry.tags],
            "metadata": {
                "mood": entry.mood,
                "stress": entry.stress,
                "sleep_hours": str(entry.sleep_hours) if entry.sleep_hours is not None else None,
                "energy": entry.energy,
                "pain": entry.pain,
                "fever_c": str(entry.fever_c) if entry.fever_c is not None else None,
                "systolic_bp": entry.systolic_bp,
                "diastolic_bp": entry.diastolic_bp,
                "blood_sugar_mg_dl": entry.blood_sugar_mg_dl,
                "pulse_bpm": entry.pulse_bpm,
                "water_ml": entry.water_ml,
            },
        },
    )


def generate_lifestyle_plan(owner, plan_type: str) -> LifestylePlan:
    context = build_lifestyle_context(owner)
    config = GEMINI_MODULES["diet_exercise"]

    generated = _call_gemini_plan(config, plan_type, context)
    if generated is None:
        generated = _contextual_fallback_plan(plan_type, context)

    plan = LifestylePlan.objects.create(
        owner=owner,
        plan_type=plan_type,
        title=generated.title.strip()[:180],
        summary=generated.summary.strip(),
        recommendations=[item.strip() for item in generated.recommendations if item.strip()],
        restrictions=[item.strip() for item in generated.restrictions if item.strip()],
        doctor_consultation_prompts=[
            item.strip() for item in generated.doctor_consultation_prompts if item.strip()
        ],
        safety_notes=[item.strip() for item in generated.safety_notes if item.strip()],
        input_context=context,
        model_name=config.model,
        prompt_version=PROMPT_VERSION,
    )
    return plan


def _call_gemini_plan(config, plan_type: str, context: dict) -> LifestylePlanSchema | None:
    if not config.api_key:
        return None

    kind_label = "food & nutrition" if plan_type == LifestylePlan.PlanType.DIET else "safe movement & exercise"
    prompt = (
        f"Create a personalized {kind_label} plan using this patient's real MedClaro context:\n"
        f"{json.dumps(context, default=str)}\n\n"
        "Focus strictly on actionable, realistic daily steps tailored to their location, food preference, "
        "allergies, conditions, abnormal lab values, active medications, and recent energy/sleep/symptoms."
    )

    try:
        client = genai.Client(api_key=config.api_key)
        response = client.models.generate_content(
            model=config.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=PLAN_SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=LifestylePlanSchema,
                temperature=0.25,
            ),
        )
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, LifestylePlanSchema):
            return parsed
        if isinstance(parsed, BaseModel):
            return LifestylePlanSchema.model_validate(parsed.model_dump())
        raw_text = (getattr(response, "text", None) or "").strip()
        if raw_text:
            return LifestylePlanSchema.model_validate_json(raw_text)
    except Exception:
        logger.exception("Gemini lifestyle plan call failed for plan_type=%s", plan_type)
    return None


def _contextual_fallback_plan(plan_type: str, context: dict) -> LifestylePlanSchema:
    profile = context.get("profile") or {}
    allergies = profile.get("allergies") or []
    food_pref = (profile.get("food_preference") or "").replace("_", " ")
    conditions = profile.get("known_conditions") or []
    allergy_line = (
        f"Strictly avoid {', '.join(allergies)} and any cross-contaminated foods."
        if allergies
        else "Avoid foods that conflict with recorded allergies or medication warnings."
    )

    if plan_type == LifestylePlan.PlanType.EXERCISE:
        return LifestylePlanSchema(
            title="Gentle weekly movement plan",
            summary=(
                f"A conservative movement guide tailored to your profile"
                + (f" ({', '.join(conditions)})" if conditions else "")
                + "."
            ),
            recommendations=[
                "Aim for 25–30 minutes of brisk walking or low-impact movement on most days if comfortable.",
                "Add 5–10 minutes of light stretching after long sitting periods.",
                "Log energy, sleep, and any pain after workouts in your Daily Journal.",
            ],
            restrictions=[
                "Pause intense exercise during fever, chest pain, dizziness, or severe symptoms.",
                "Confirm intensity limits with your doctor before starting strenuous training.",
            ],
            doctor_consultation_prompts=[
                "Are there any activity limits based on my recent labs or blood pressure?",
                "What heart rate or weekly target is safest for me right now?",
            ],
            safety_notes=[
                "Educational lifestyle guidance only — not a medical prescription.",
                "Seek prompt care for chest pain, fainting, or shortness of breath during activity.",
            ],
        )

    return LifestylePlanSchema(
        title=f"Personalized {food_pref + ' ' if food_pref else ''}food guide",
        summary=(
            "A practical daily eating guide using your saved preferences, allergies, and lab results."
        ),
        recommendations=[
            f"Build meals around high-fiber vegetables, {food_pref or 'balanced'} protein sources, oats/legumes, and whole grains.",
            "Keep meal timings steady and stay well-hydrated across the day.",
            "Limit sugary drinks and heavily processed snacks while tracking energy in your journal.",
        ],
        restrictions=[
            allergy_line,
            "Check with your doctor before starting restrictive diets or high-dose supplements.",
        ],
        doctor_consultation_prompts=[
            "Which food adjustments matter most for my latest lab markers?",
            "Do any of my active medicines require avoiding specific foods?",
        ],
        safety_notes=[
            "Educational nutrition guidance only — not medical treatment.",
            "Confirm major diet or supplement changes with a qualified clinician or dietitian.",
        ],
    )


def build_lifestyle_context(owner) -> dict:
    profile = getattr(owner, "health_profile", None)
    recent_reports = list(
        ReportAnalysis.objects.filter(
            owner=owner,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
        )
        .select_related("document")
        .prefetch_related("biomarkers")
        .order_by("-document__source_date", "-created_at")[:3]
    )
    trends = TrendInsight.objects.filter(owner=owner).order_by("label", "biomarker_name")[:8]
    medicines = (
        Medication.objects.filter(owner=owner)
        .select_related("analysis")
        .order_by("-analysis__prescription_date", "-created_at")[:12]
    )
    recent_symptoms = SymptomLog.objects.filter(owner=owner).order_by("-started_at")[:5]
    recent_journal = JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:5]

    return {
        "profile": _profile_context(profile),
        "recent_reports": [
            {
                "title": r.document.title,
                "date": r.document.source_date.isoformat() if r.document.source_date else None,
                "health_score": r.health_score,
                "abnormal_biomarkers": [
                    {
                        "name": bm.name,
                        "value": bm.value,
                        "unit": bm.unit,
                        "normal_range": bm.normal_range,
                        "status": bm.status,
                    }
                    for bm in r.biomarkers.all()
                    if bm.status != "normal"
                ][:8],
            }
            for r in recent_reports
        ],
        "trends": [
            {
                "biomarker": trend.biomarker_name,
                "label": trend.label,
                "latest_value": trend.latest_value,
                "unit": trend.unit,
            }
            for trend in trends
        ],
        "medications": [
            {
                "brand_name": medication.brand_name,
                "active_ingredient": medication.active_ingredient,
                "food_warnings": medication.food_warnings,
                "is_expired": medication.analysis.is_expired,
            }
            for medication in medicines
        ],
        "recent_symptoms": [
            {"symptom": s.symptom, "severity": s.severity, "pain_level": s.pain_level}
            for s in recent_symptoms
        ],
        "recent_journal": [
            {
                "date": j.entry_date.isoformat(),
                "mood": j.mood,
                "stress": j.stress,
                "sleep_hours": str(j.sleep_hours) if j.sleep_hours is not None else None,
                "energy": j.energy,
                "water_ml": j.water_ml,
            }
            for j in recent_journal
        ],
    }


def search_journal(owner, query: str):
    entries = JournalEntry.objects.filter(owner=owner)
    if query:
        entries = entries.filter(
            Q(title__icontains=query)
            | Q(notes__icontains=query)
            | Q(tags__icontains=query)
        )
    return entries


def _profile_context(profile: HealthProfile | None) -> dict:
    if not profile or not profile.privacy_consent:
        return {"exists": bool(profile), "privacy_consent": False}
    return {
        "exists": True,
        "privacy_consent": True,
        "age": profile.age,
        "gender": profile.gender,
        "height_cm": str(profile.height_cm) if profile.height_cm is not None else None,
        "weight_kg": str(profile.weight_kg) if profile.weight_kg is not None else None,
        "food_preference": profile.food_preference,
        "exercise": profile.exercise,
        "sleep_hours": str(profile.sleep_hours) if profile.sleep_hours is not None else None,
        "location": profile.location,
        "pregnancy_status": profile.pregnancy_status,
        "allergies": list(profile.allergies.values_list("name", flat=True)),
        "known_conditions": list(profile.known_conditions.values_list("name", flat=True)),
    }


def _journal_summary(entry: JournalEntry) -> str:
    parts = []
    if entry.mood:
        parts.append(f"mood {entry.mood}/10")
    if entry.stress:
        parts.append(f"stress {entry.stress}/10")
    if entry.sleep_hours is not None:
        parts.append(f"sleep {entry.sleep_hours}h")
    if entry.water_ml:
        parts.append(f"water {entry.water_ml}ml")
    if entry.notes:
        parts.append(entry.notes[:100])
    return "; ".join(parts) or "Daily health measurements logged."
