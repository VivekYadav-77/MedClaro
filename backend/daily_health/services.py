from __future__ import annotations

import json
import logging

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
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
PROMPT_VERSION = "lifestyle-planner-v3-gemini"
URGENT_SYMPTOMS = {"chest pain", "trouble breathing", "fainting", "severe allergic reaction"}

HIGHER_IS_BETTER_METRICS = [
    ("sleep_hours", "Sleep", "h", 0.3),
    ("energy", "Energy", "/10", 0.5),
    ("mood", "Mood", "/10", 0.5),
    ("water_ml", "Water intake", "ml", 150.0),
]

LOWER_IS_BETTER_METRICS = [
    ("stress", "Stress", "/10", 0.5),
    ("pain", "Pain", "/10", 0.5),
    ("systolic_bp", "BP (top)", "mmHg", 3.0),
    ("diastolic_bp", "BP (bottom)", "mmHg", 2.0),
    ("blood_sugar_mg_dl", "Blood sugar", "mg/dL", 4.0),
]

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
        .prefetch_related("schedules")
        .order_by("-analysis__prescription_date", "-created_at")[:12]
    )
    recent_symptoms = SymptomLog.objects.filter(owner=owner, ended_at__isnull=True).order_by("-started_at")[:5]
    resolved_symptoms = SymptomLog.objects.filter(owner=owner, ended_at__isnull=False).order_by("-ended_at")[:3]
    recent_journal = JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:5]
    weekly_progress = compute_weekly_progress(owner)

    active_meds = []
    stopped_meds = []
    for medication in medicines:
        schedule = medication.schedules.first()
        plan = (schedule.notification_plan or {}) if schedule else {}
        user_status = plan.get("user_status") or (schedule.reminder_status if schedule else "planned")
        entry = {
            "brand_name": medication.brand_name,
            "active_ingredient": medication.active_ingredient,
            "food_warnings": medication.food_warnings,
            "status": user_status,
            "reason": plan.get("user_reason", ""),
            "is_expired_rx": medication.analysis.is_expired,
        }
        if user_status in {"completed", "stopped", "paused"}:
            stopped_meds.append(entry)
        else:
            active_meds.append(entry)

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
        "medications": active_meds,
        "stopped_or_finished_medications": stopped_meds,
        "ongoing_symptoms": [
            {"symptom": s.symptom, "severity": s.severity, "pain_level": s.pain_level}
            for s in recent_symptoms
        ],
        "recently_resolved_symptoms": [
            {"symptom": s.symptom, "ended_at": s.ended_at.date().isoformat() if s.ended_at else None}
            for s in resolved_symptoms
        ],
        "weekly_progress": weekly_progress,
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


def update_symptom_status(symptom_log: SymptomLog, state: str, note: str = "") -> SymptomLog:
    """Append a dated status update without erasing original symptom history or duplicating clicks."""
    today_label = timezone.now().strftime("%d %b")
    clean_note = note.strip()[:160]
    label_map = {
        "ongoing": "Ongoing",
        "improving": "Improving",
        "worsening": "Getting worse",
        "severe": "Marked Severe",
        "resolved": "Resolved",
    }
    entry_line = f"[{today_label}] {label_map.get(state, state.title())}"
    if clean_note:
        entry_line += f": {clean_note}"

    existing_lines = [line.strip() for line in (symptom_log.notes or "").splitlines() if line.strip()]
    # Deduplicate consecutive identical updates on the same day so double-clicks don't spam notes.
    if not existing_lines or existing_lines[-1] != entry_line:
        existing_lines.append(entry_line)
        symptom_log.notes = "\n".join(existing_lines)

    if state == "resolved":
        symptom_log.ended_at = timezone.now()
    elif state in {"ongoing", "improving", "worsening", "severe"}:
        symptom_log.ended_at = None
        if state == "severe":
            symptom_log.severity = SymptomLog.Severity.SEVERE

    symptom_log.save()
    return apply_symptom_safety(symptom_log)


def compute_plan_freshness(plan: LifestylePlan) -> tuple[bool, str]:
    now = timezone.now()
    if (now - plan.generated_at).days > 30:
        return True, "Generated more than 30 days ago."

    newer_report = (
        ReportAnalysis.objects.filter(
            owner=plan.owner,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
            completed_at__gt=plan.generated_at,
        )
        .select_related("document")
        .first()
    )
    if newer_report:
        return True, f"Newer lab report available ({newer_report.document.title})."

    profile = getattr(plan.owner, "health_profile", None)
    if profile and profile.updated_at > plan.generated_at:
        return True, "Your health profile was updated after this plan was created."

    return False, ""


def compute_weekly_progress(owner) -> dict:
    """Compare last 7 days vs. previous 7 days across polarity-aware daily metrics & feelings."""
    today = timezone.now().date()
    curr_start = today - timedelta(days=6)
    prev_start = today - timedelta(days=13)
    prev_end = today - timedelta(days=7)

    curr_journal = list(JournalEntry.objects.filter(owner=owner, entry_date__gte=curr_start, entry_date__lte=today))
    prev_journal = list(JournalEntry.objects.filter(owner=owner, entry_date__gte=prev_start, entry_date__lte=prev_end))

    curr_symptoms = list(SymptomLog.objects.filter(owner=owner, started_at__date__gte=curr_start, started_at__date__lte=today))
    prev_symptoms = list(SymptomLog.objects.filter(owner=owner, started_at__date__gte=prev_start, started_at__date__lte=prev_end))

    improved: list[dict] = []
    needs_attention: list[dict] = []
    steady: list[dict] = []
    missing_signals: list[str] = []

    def _avg(entries, field):
        vals = [float(getattr(e, field)) for e in entries if getattr(e, field) is not None]
        return round(sum(vals) / len(vals), 1) if vals else None

    for field, label, unit, min_delta in HIGHER_IS_BETTER_METRICS:
        curr_val = _avg(curr_journal, field)
        prev_val = _avg(prev_journal, field)
        if curr_val is None:
            missing_signals.append(label)
            continue
        if prev_val is None:
            steady.append({"metric": label, "previous": None, "current": curr_val, "delta": None, "unit": unit, "direction": "baseline"})
            continue
        delta = round(curr_val - prev_val, 1)
        item = {"metric": label, "previous": prev_val, "current": curr_val, "delta": delta, "unit": unit}
        if delta >= min_delta:
            improved.append({**item, "direction": "improved"})
        elif delta <= -min_delta:
            needs_attention.append({**item, "direction": "dropped"})
        else:
            steady.append({**item, "direction": "steady"})

    for field, label, unit, min_delta in LOWER_IS_BETTER_METRICS:
        curr_val = _avg(curr_journal, field)
        prev_val = _avg(prev_journal, field)
        if curr_val is None:
            continue
        if prev_val is None:
            steady.append({"metric": label, "previous": None, "current": curr_val, "delta": None, "unit": unit, "direction": "baseline"})
            continue
        delta = round(curr_val - prev_val, 1)
        item = {"metric": label, "previous": prev_val, "current": curr_val, "delta": delta, "unit": unit}
        if delta <= -min_delta:
            improved.append({**item, "direction": "improved"})
        elif delta >= min_delta:
            needs_attention.append({**item, "direction": "worsened"})
        else:
            steady.append({**item, "direction": "steady"})

    # Symptom count (lower is better; treat 0 previous logs as baseline, not "worsened")
    curr_sym_count = len(curr_symptoms)
    prev_sym_count = len(prev_symptoms)
    if curr_sym_count > 0 or prev_sym_count > 0:
        if prev_sym_count == 0:
            steady.append(
                {
                    "metric": "Symptoms logged",
                    "previous": None,
                    "current": curr_sym_count,
                    "delta": None,
                    "unit": "logs",
                    "direction": "baseline",
                }
            )
        else:
            delta = curr_sym_count - prev_sym_count
            sym_item = {
                "metric": "Symptoms logged",
                "previous": prev_sym_count,
                "current": curr_sym_count,
                "delta": delta,
                "unit": "logs",
            }
            if delta < 0:
                improved.append({**sym_item, "direction": "improved"})
            elif delta > 0:
                needs_attention.append({**sym_item, "direction": "worsened"})
            else:
                steady.append({**sym_item, "direction": "steady"})

    # User subjective feeling tags from JournalEntry.tags (e.g. "feeling:better")
    feelings = []
    for entry in curr_journal:
        for tag in entry.tags or []:
            if isinstance(tag, str) and tag.startswith("feeling:"):
                feelings.append(tag.split(":", 1)[1].strip().lower())

    latest_feeling = feelings[0] if feelings else None
    mismatch_flags: list[str] = []
    mismatch_messages: list[str] = []

    if latest_feeling in {"worse", "severe"} and not needs_attention:
        mismatch_flags.append("feels_worse_despite_stable_metrics")
        mismatch_messages.append(
            "Your logged numbers look steady or improving, yet you reported feeling "
            f"{latest_feeling} — worth mentioning to your doctor."
        )
    elif latest_feeling == "better" and len(needs_attention) > len(improved):
        mismatch_flags.append("feels_better_despite_worsening_metrics")
        mismatch_messages.append(
            "You reported feeling better overall, though a few logged metrics slipped this week — keep tracking both."
        )

    logged_dates = {e.entry_date for e in curr_journal} | {s.started_at.date() for s in curr_symptoms}

    return {
        "window": {
            "current_start": curr_start.isoformat(),
            "current_end": today.isoformat(),
            "previous_start": prev_start.isoformat(),
            "previous_end": prev_end.isoformat(),
        },
        "logged_days_this_week": len(logged_dates),
        "improved": improved,
        "needs_attention": needs_attention,
        "steady": steady,
        "missing_signals": missing_signals,
        "user_feeling": latest_feeling,
        "mismatch_flags": mismatch_flags,
        "mismatch_messages": mismatch_messages,
    }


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
