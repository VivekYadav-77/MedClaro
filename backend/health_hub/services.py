import json
import logging

from django.db.models import Count
from django.utils import timezone
from google import genai
from google.genai import types

from ai_services.gemini_config import GEMINI_MODULES
from daily_health.models import JournalEntry, SymptomLog
from daily_health.services import compute_weekly_progress
from health_profiles.models import HealthProfile
from health_trends.models import TimelineEvent, TrendInsight
from medication_intelligence.models import (
    Medication,
    MedicationSchedule,
    MedicationWarning,
    PrescriptionAnalysis,
)
from report_analysis.models import ReportAnalysis
from report_analysis.serializers import compute_report_freshness

from .models import AssistantConversation, AssistantMessage


logger = logging.getLogger(__name__)
PROMPT_VERSION = "health-assistant-v5-gemini"
ASSISTANT_SYSTEM_INSTRUCTION = (
    "You are MedClaro, a warm, crystal-clear personal health guide talking to a real patient. "
    "Rules:\n"
    "1. MATCH THE USER'S REQUESTED LENGTH & TONE FIRST. If they ask for 'short', 'simple', "
    "'quick', or 'in 2 lines', keep the ENTIRE answer very concise (50-85 words, easy everyday words, "
    "zero jargon). Never pad a short answer with filler.\n"
    "2. SEPARATE ACTIVE VS. ARCHIVED. Treat `active_today` items (current reports, active medicines, "
    "ongoing symptoms) as today's status. Treat `historical_archive` (superseded/old reports, finished/stopped/"
    "expired medicines, resolved symptoms) strictly as past history — NEVER say 'you are currently taking' "
    "for a finished, stopped, or expired medicine.\n"
    "3. HONOR MISMATCH FLAGS. If `mismatch_flags` includes:\n"
    "   - `taking_expired_rx`: gently remind them to confirm a refill with their doctor.\n"
    "   - `stopped_for_side_effect`: mention it carefully as a past side-effect stop.\n"
    "   - `feels_worse_despite_stable_metrics`: validate their feeling and note that feeling worse despite "
    "steady numbers is worth mentioning to a doctor.\n"
    "   - `feels_better_despite_worsening_metrics`: celebrate feeling better while gently flagging the rising number.\n"
    "4. SAFETY FIRST. If `prescription_warnings` contains any `critical` or `high` warning on an active "
    "prescription (especially an allergy match like Amoxicillin / Amoxil), ALWAYS state it plainly in 1 short sentence.\n"
    "5. GROUND EVERY FACT in exact names/values from the records. Never say 'based on the JSON' or 'in your context'.\n"
    "6. Never diagnose, prescribe, or change doses."
)
SENSITIVE_TERMS = {
    "diagnose",
    "diagnosis",
    "emergency",
    "urgent",
    "chest pain",
    "suicide",
    "overdose",
    "allergic reaction",
    "trouble breathing",
}


def build_dashboard(owner) -> dict:
    profile = _profile_summary(owner)
    latest_report = _latest_report(owner)
    latest_prescription = _latest_prescription(owner)
    alerts = _ranked_alerts(owner)
    suggestions = _suggestions(owner, profile, latest_report, latest_prescription, alerts)
    upcoming_reminders = _upcoming_reminders(owner)
    timeline = _recent_timeline(owner)
    trend_alerts = _trend_alerts(owner)

    return {
        "profile": profile,
        "health_score": latest_report.get("health_score"),
        "health_status": latest_report.get("health_status", "unknown"),
        "latest_report": latest_report,
        "latest_prescription": latest_prescription,
        "trend_alerts": trend_alerts,
        "upcoming_reminders": upcoming_reminders,
        "alerts": alerts,
        "suggestions": suggestions,
        "timeline": timeline,
        "care_overview": _care_overview(owner),
        "family_updates": _family_updates(owner),
        "empty_states": {
            "family_updates": "Share access with family members in Family Care to see updates here.",
            "symptoms": "Log daily symptoms or journal notes in Daily Health to include them here.",
        },
    }


def _care_overview(owner) -> dict:
    try:
        from datetime import timedelta
        from future_modules.models import Appointment, InsurancePolicy, VaccinationRecord
        from future_modules.services import build_wearable_metric_plan, get_personalized_education

        today = timezone.localdate()
        now = timezone.now()
        due_vaccines = list(
            VaccinationRecord.objects.filter(
                owner=owner,
                next_due_on__lte=today + timedelta(days=30),
            )
            .exclude(status__in=[VaccinationRecord.Status.COMPLETED, VaccinationRecord.Status.SKIPPED])
            .order_by("next_due_on")[:3]
        )
        upcoming_appts = list(
            Appointment.objects.filter(
                owner=owner,
                status=Appointment.Status.UPCOMING,
                appointment_at__gte=now - timedelta(hours=1),
            ).order_by("appointment_at")[:3]
        )
        wearable = build_wearable_metric_plan(owner)
        education = get_personalized_education(owner, only_recommended=True)[:2] or get_personalized_education(owner)[:2]
        return {
            "due_vaccines": [
                {
                    "id": v.id,
                    "vaccine_name": v.vaccine_name,
                    "next_due_on": v.next_due_on.isoformat() if v.next_due_on else None,
                    "is_overdue": bool(v.next_due_on and v.next_due_on < today),
                }
                for v in due_vaccines
            ],
            "upcoming_appointments": [
                {
                    "id": a.id,
                    "title": a.title,
                    "doctor_name": a.doctor_name,
                    "appointment_at": a.appointment_at.isoformat(),
                }
                for a in upcoming_appts
            ],
            "insurance_count": InsurancePolicy.objects.filter(owner=owner).count(),
            "wearable_avg_steps": (wearable.get("weekly_averages") or {}).get("avg_steps"),
            "recommended_education": [
                {
                    "id": item["id"],
                    "title": item["title"],
                    "content_type": item["content_type"],
                    "reading_minutes": item["reading_minutes"],
                    "reason": (item.get("match_reasons") or [""])[0],
                }
                for item in education
            ],
        }
    except Exception:
        return {}


def _family_updates(owner) -> list[dict]:
    try:
        from family_care.services import get_pending_invitations_for_user, list_shared_with_me
        from family_care.models import FamilyAccessAudit

        updates: list[dict] = []
        for inv in get_pending_invitations_for_user(owner)[:2]:
            updates.append(
                {
                    "kind": "pending_invite",
                    "title": f"Invite from {inv.circle.name}",
                    "summary": f"Role: {inv.membership.role.replace('_', ' ')}. Open Family Care to accept or decline.",
                    "created_at": inv.created_at.isoformat(),
                }
            )
        for person in list_shared_with_me(owner)[:3]:
            if person.get("urgent_alert_count", 0) > 0:
                updates.append(
                    {
                        "kind": "loved_one_alert",
                        "title": f"{person['owner_name']} has {person['urgent_alert_count']} active alert(s)",
                        "summary": f"Check {person['owner_name']}'s shared health overview in Family Care.",
                        "created_at": person["last_updated"].isoformat()
                        if hasattr(person["last_updated"], "isoformat")
                        else str(person["last_updated"]),
                    }
                )
        for event in (
            FamilyAccessAudit.objects.filter(
                circle__owner=owner,
                action__in=["invitation_accepted", "viewed_shared_profile", "member_left"],
            )
            .order_by("-created_at")[:2]
        ):
            updates.append(
                {
                    "kind": event.action,
                    "title": event.action.replace("_", " ").capitalize(),
                    "summary": event.summary,
                    "created_at": event.created_at.isoformat(),
                }
            )
        return updates[:5]
    except Exception:
        return []


def build_assistant_context(owner) -> dict:
    profile = getattr(owner, "health_profile", None)
    recent_reports = list(
        ReportAnalysis.objects.filter(
            owner=owner,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
        )
        .select_related("document")
        .prefetch_related("biomarkers")
        .order_by("-document__source_date", "-created_at")[:6]
    )
    current_medications = list(
        Medication.objects.filter(owner=owner)
        .select_related("analysis", "analysis__document")
        .prefetch_related("schedules", "warnings")
        .order_by("-analysis__prescription_date", "-created_at")[:20]
    )
    symptoms = list(SymptomLog.objects.filter(owner=owner).order_by("-started_at")[:10])
    journal_entries = list(JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:10])
    raw_warnings = list(
        MedicationWarning.objects.filter(analysis__owner=owner)
        .select_related("medication", "analysis")
    )
    warnings = sorted(
        raw_warnings,
        key=lambda w: (-_severity_priority(w.severity), -w.created_at.timestamp()),
    )[:12]
    trends = list(TrendInsight.objects.filter(owner=owner).order_by("label", "biomarker_name")[:15])

    active_reports = []
    archived_reports = []
    for report in recent_reports:
        lifecycle = (report.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = lifecycle.get("status")
        freshness = compute_report_freshness(report)
        serialized = {
            "id": report.id,
            "document_title": report.document.title,
            "source_date": report.document.source_date.isoformat() if report.document.source_date else None,
            "system_freshness": freshness,
            "user_status": user_status or freshness,
            "health_score": report.health_score,
            "health_status": report.health_status,
            "overall_summary": (report.analysis_payload or {}).get("overall_summary", ""),
            "key_findings": report.key_findings[:4],
            "abnormal_biomarkers": [
                {
                    "name": bm.name,
                    "value": bm.value,
                    "unit": bm.unit,
                    "normal_range": bm.normal_range,
                    "status": bm.status,
                }
                for bm in report.biomarkers.all()
                if bm.status != "normal"
            ][:8],
            "doctor_prompts": report.doctor_prompts[:3],
        }
        if user_status in {"superseded", "archived"} or freshness == "historical":
            archived_reports.append(serialized)
        else:
            active_reports.append(serialized)

    active_meds = []
    past_meds = []
    mismatch_flags: list[str] = []
    for medication in current_medications:
        schedule = medication.schedules.first()
        plan = (schedule.notification_plan or {}) if schedule else {}
        rx_lifecycle = (medication.analysis.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = plan.get("user_status") or rx_lifecycle.get("status") or (schedule.reminder_status if schedule else "planned")
        user_reason = plan.get("user_reason") or rx_lifecycle.get("reason") or ""
        is_exp = medication.analysis.is_expired
        med_obj = {
            "brand_name": medication.brand_name,
            "active_ingredient": medication.active_ingredient,
            "strength": medication.strength,
            "purpose": medication.purpose,
            "prescription_title": medication.analysis.document.title,
            "prescription_date": (
                medication.analysis.prescription_date.isoformat()
                if medication.analysis.prescription_date
                else None
            ),
            "is_expired": is_exp,
            "user_status": user_status,
            "user_reason": user_reason,
            "schedules": [
                {
                    "dosage": s.dosage,
                    "frequency": s.frequency,
                    "timing": s.timing,
                }
                for s in medication.schedules.all()
            ],
        }
        if user_status in {"completed", "stopped", "paused"}:
            past_meds.append(med_obj)
            if user_status == "stopped" and "side effect" in user_reason.lower():
                mismatch_flags.append(f"stopped_for_side_effect:{medication.brand_name}")
        elif is_exp and user_status in {"active", "ongoing_renewed"}:
            active_meds.append(med_obj)
            mismatch_flags.append(f"taking_expired_rx:{medication.brand_name}")
        elif is_exp:
            past_meds.append(med_obj)
        else:
            active_meds.append(med_obj)

    weekly_progress = compute_weekly_progress(owner)
    for flag in weekly_progress.get("mismatch_flags", []):
        if flag not in mismatch_flags:
            mismatch_flags.append(flag)

    ongoing_symptoms = [s for s in symptoms if s.ended_at is None]
    resolved_symptoms = [s for s in symptoms if s.ended_at is not None]

    return {
        "profile": _profile_context_dict(profile),
        "allergies": _profile_relation(profile, "allergies", ["name", "reaction", "severity"]),
        "known_conditions": _profile_relation(profile, "known_conditions", ["name", "status"]),
        "family_history": _profile_relation(profile, "family_history", ["relation", "condition"]),
        "recent_reports": active_reports + archived_reports,
        "biomarker_trends": [
            {
                "biomarker": trend.biomarker_name,
                "label": trend.label,
                "latest_value": trend.latest_value,
                "unit": trend.unit,
                "risk_awareness": trend.risk_awareness[:2],
            }
            for trend in trends
        ],
        "current_medicines": active_meds + past_meds,
        "prescription_warnings": [
            {
                "title": warning.title,
                "severity": warning.severity,
                "type": warning.warning_type,
                "medicine": warning.medication.brand_name if warning.medication else None,
                "message": warning.message,
                "is_expired_rx": warning.analysis.is_expired,
            }
            for warning in warnings
        ],
        "active_today": {
            "current_reports": active_reports,
            "active_medicines": active_meds,
            "ongoing_symptoms": [
                {
                    "symptom": s.symptom,
                    "severity": s.severity,
                    "pain_level": s.pain_level,
                    "started_at": s.started_at,
                    "doctor_consultation_recommended": s.doctor_consultation_recommended,
                }
                for s in ongoing_symptoms
            ],
            "weekly_progress": weekly_progress,
        },
        "historical_archive": {
            "older_or_superseded_reports": archived_reports,
            "finished_stopped_or_expired_medicines": past_meds,
            "resolved_symptoms": [
                {
                    "symptom": s.symptom,
                    "ended_at": s.ended_at,
                }
                for s in resolved_symptoms
            ],
        },
        "mismatch_flags": mismatch_flags,
        "symptoms_and_journal": {
            "recent_symptoms": [
                {
                    "symptom": symptom.symptom,
                    "severity": symptom.severity,
                    "pain_level": symptom.pain_level,
                    "started_at": symptom.started_at,
                    "ended_at": symptom.ended_at,
                    "doctor_consultation_recommended": symptom.doctor_consultation_recommended,
                }
                for symptom in symptoms
            ],
            "recent_journal": [
                {
                    "entry_date": entry.entry_date,
                    "title": entry.title,
                    "mood": entry.mood,
                    "stress": entry.stress,
                    "sleep_hours": str(entry.sleep_hours) if entry.sleep_hours is not None else None,
                    "energy": entry.energy,
                    "water_ml": entry.water_ml,
                    "systolic_bp": entry.systolic_bp,
                    "diastolic_bp": entry.diastolic_bp,
                    "blood_sugar_mg_dl": entry.blood_sugar_mg_dl,
                    "tags": entry.tags,
                    "notes": entry.notes[:160],
                }
                for entry in journal_entries
            ],
        },
        "family_context": [],
        "ecosystem_summary": _ecosystem_assistant_summary(owner),
        "assembled_at": timezone.now().isoformat(),
    }


def _ecosystem_assistant_summary(owner) -> dict:
    try:
        from datetime import timedelta
        from future_modules.models import Appointment, InsurancePolicy, VaccinationRecord
        from future_modules.services import build_wearable_metric_plan

        today = timezone.localdate()
        now = timezone.now()
        overdue_vaccines = list(
            VaccinationRecord.objects.filter(
                owner=owner,
                next_due_on__lt=today,
            )
            .exclude(status__in=[VaccinationRecord.Status.COMPLETED, VaccinationRecord.Status.SKIPPED])
            .values_list("vaccine_name", flat=True)[:5]
        )
        upcoming_appts = list(
            Appointment.objects.filter(
                owner=owner,
                status=Appointment.Status.UPCOMING,
                appointment_at__gte=now - timedelta(hours=1),
                appointment_at__lte=now + timedelta(days=30),
            ).order_by("appointment_at")[:3]
        )
        wearable_avgs = (build_wearable_metric_plan(owner).get("weekly_averages") or {})
        return {
            "overdue_vaccines": overdue_vaccines,
            "upcoming_appointments": [
                {"title": a.title, "doctor_name": a.doctor_name, "date": a.appointment_at.date().isoformat()}
                for a in upcoming_appts
            ],
            "insurance_policies_saved": InsurancePolicy.objects.filter(owner=owner).count(),
            "wearable_7d_averages": wearable_avgs,
        }
    except Exception:
        return {}


def create_assistant_turn(owner, message: str, conversation_id: int | None = None) -> AssistantConversation:
    context = build_assistant_context(owner)
    conversation = _conversation_for(owner, conversation_id, context)
    AssistantMessage.objects.create(
        conversation=conversation,
        role=AssistantMessage.Role.USER,
        content=message,
    )
    safety_flags = _safety_flags(message)
    response = _generate_assistant_response(message, context, safety_flags, conversation)
    AssistantMessage.objects.create(
        conversation=conversation,
        role=AssistantMessage.Role.ASSISTANT,
        content=response,
        safety_flags=safety_flags,
        cited_context={
            "reports_used": len(context["recent_reports"]),
            "medicines_used": len(context["current_medicines"]),
            "trends_used": len(context["biomarker_trends"]),
            "warnings_used": len(context["prescription_warnings"]),
        },
    )
    conversation.context_snapshot = context
    conversation.safety_review_required = bool(safety_flags)
    conversation.safety_review_notes = _safety_notes(safety_flags)
    conversation.save(
        update_fields=[
            "context_snapshot",
            "safety_review_required",
            "safety_review_notes",
            "updated_at",
        ]
    )
    return conversation


def _conversation_for(owner, conversation_id: int | None, context: dict) -> AssistantConversation:
    if conversation_id:
        return AssistantConversation.objects.get(owner=owner, id=conversation_id)
    return AssistantConversation.objects.create(
        owner=owner,
        context_snapshot=context,
        model_name=GEMINI_MODULES["health_assistant"].model,
        prompt_version=PROMPT_VERSION,
    )


def _generate_assistant_response(
    message: str,
    context: dict,
    safety_flags: list[str],
    conversation: AssistantConversation,
) -> str:
    config = GEMINI_MODULES["health_assistant"]
    if not config.api_key:
        return _context_fallback_response(context, safety_flags)

    history_lines = []
    for past in conversation.messages.order_by("-created_at")[:6]:
        if past.content == message and past.role == AssistantMessage.Role.USER:
            continue
        history_lines.append(f"{past.role.upper()}: {past.content}")
    history_lines.reverse()

    safe_context = {
        "profile": context.get("profile") if (context.get("profile") or {}).get("privacy_consent") else {"note": "Profile consent not enabled"},
        "allergies": context.get("allergies", []),
        "known_conditions": context.get("known_conditions", []),
        "family_history": context.get("family_history", []),
        "active_today": context.get("active_today", {}),
        "historical_archive": context.get("historical_archive", {}),
        "mismatch_flags": context.get("mismatch_flags", []),
        "biomarker_trends": context.get("biomarker_trends", []),
        "prescription_warnings": context.get("prescription_warnings", []),
        "recent_journal": (context.get("symptoms_and_journal") or {}).get("recent_journal", []),
        "ecosystem_summary": context.get("ecosystem_summary", {}),
    }

    prompt = (
        "PATIENT HEALTH MEMORY CONTEXT (JSON):\n"
        f"{json.dumps(safe_context, default=str)}\n\n"
        + (f"RECENT CONVERSATION:\n" + "\n".join(history_lines) + "\n\n" if history_lines else "")
        + f"USER QUESTION:\n{message}\n\n"
        + (
            "SAFETY ALERT: This question contains potentially urgent or sensitive terms "
            f"({', '.join(safety_flags)}). Strongly advise contacting a qualified clinician "
            "or local emergency service right away, and do NOT attempt to diagnose.\n"
            if safety_flags
            else ""
        )
        + (
            "Answer naturally, directly, and concisely matching the user's exact request. "
            "Lead with the newest report findings, flag any critical allergy/medicine conflict plainly, "
            "and never treat expired prescriptions as currently active. Do not invent facts."
        )
    )

    try:
        client = genai.Client(api_key=config.api_key)
        res = client.models.generate_content(
            model=config.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=ASSISTANT_SYSTEM_INSTRUCTION,
                temperature=0.25,
            ),
        )
        text = (getattr(res, "text", None) or "").strip()
        if text:
            if safety_flags and "qualified clinician" not in text.lower():
                text += (
                    "\n\nBecause your question may be urgent or sensitive, please contact a "
                    "qualified clinician or local emergency service for immediate guidance."
                )
            return text
    except Exception:
        logger.exception("Gemini health assistant call failed for conversation_id=%s", conversation.id)

    return _context_fallback_response(context, safety_flags)


def _context_fallback_response(context: dict, safety_flags: list[str]) -> str:
    report_count = len(context["recent_reports"])
    medicine_count = len(context["current_medicines"])
    trend_count = len(context["biomarker_trends"])
    warning_count = len(context["prescription_warnings"])
    parts = [
        "I reviewed your MedClaro context and can help you prepare safer next questions.",
        f"I see {report_count} recent report(s), {trend_count} trend item(s), {medicine_count} medicine(s), and {warning_count} prescription warning(s).",
    ]
    if context["biomarker_trends"]:
        first_trend = context["biomarker_trends"][0]
        parts.append(
            f"One trend to discuss is {first_trend['biomarker']} marked {first_trend['label']}."
        )
    if context["prescription_warnings"]:
        warning = context["prescription_warnings"][0]
        parts.append(
            f"Medication safety note: {warning['title']} is marked {warning['severity']}."
        )
    if safety_flags:
        parts.append(
            "Because your question may be sensitive or urgent, please contact a qualified clinician or local emergency service for real-time medical decisions."
        )
    else:
        parts.append(
            "This is educational guidance, not a diagnosis. Use it to organize a conversation with your doctor."
        )
    return " ".join(parts)


def _safety_flags(message: str) -> list[str]:
    lowered = message.lower()
    return sorted(term for term in SENSITIVE_TERMS if term in lowered)


def _safety_notes(flags: list[str]) -> list[str]:
    if not flags:
        return []
    return [
        "Sensitive medical intent detected.",
        "Assistant response avoided diagnosis and directed user toward qualified care.",
    ]


def _profile_summary(owner) -> dict:
    profile = getattr(owner, "health_profile", None)
    if not profile:
        return {"exists": False, "completion_percentage": 0}
    return {
        "exists": True,
        "completion_percentage": profile.completion_percentage,
        "age": profile.age,
        "gender": profile.gender,
        "privacy_consent": profile.privacy_consent,
        "allergy_count": profile.allergies.count(),
        "condition_count": profile.known_conditions.count(),
    }


def _profile_context_dict(profile: HealthProfile | None) -> dict:
    return _serialize_profile(profile)


def _serialize_profile(profile: HealthProfile | None) -> dict:
    if not profile:
        return {"exists": False}
    return {
        "exists": True,
        "age": profile.age,
        "gender": profile.gender,
        "blood_group": profile.blood_group,
        "smoking": profile.smoking,
        "alcohol": profile.alcohol,
        "exercise": profile.exercise,
        "sleep_hours": str(profile.sleep_hours) if profile.sleep_hours is not None else None,
        "pregnancy_status": profile.pregnancy_status,
        "preferred_language": profile.preferred_language,
        "privacy_consent": profile.privacy_consent,
    }


def _profile_relation(profile, relation: str, fields: list[str]) -> list[dict]:
    if not profile:
        return []
    return [
        {field: getattr(item, field) for field in fields}
        for item in getattr(profile, relation).all()
    ]


def _latest_report(owner) -> dict:
    report = (
        ReportAnalysis.objects.filter(
            owner=owner,
            status=ReportAnalysis.ProcessingStatus.COMPLETED,
        )
        .select_related("document")
        .order_by("-created_at")
        .first()
    )
    if not report:
        return {}
    return {
        "id": report.id,
        "document_id": report.document_id,
        "document_title": report.document.title,
        "health_score": report.health_score,
        "health_status": report.health_status,
        "key_findings": report.key_findings[:3],
        "created_at": report.created_at,
    }


def _latest_prescription(owner) -> dict:
    prescription = (
        PrescriptionAnalysis.objects.filter(
            owner=owner,
            status=PrescriptionAnalysis.ProcessingStatus.COMPLETED,
        )
        .select_related("document")
        .annotate(medication_count=Count("medications"))
        .order_by("-created_at")
        .first()
    )
    if not prescription:
        return {}
    return {
        "id": prescription.id,
        "document_id": prescription.document_id,
        "document_title": prescription.document.title,
        "medication_count": prescription.medication_count,
        "warning_count": prescription.medication_warnings.count(),
        "is_expired": prescription.is_expired,
        "created_at": prescription.created_at,
    }


def _trend_alerts(owner) -> list[dict]:
    return [
        {
            "id": trend.id,
            "biomarker": trend.biomarker_name,
            "label": trend.label,
            "latest_value": trend.latest_value,
            "unit": trend.unit,
            "doctor_prompts": trend.doctor_prompts[:2],
        }
        for trend in TrendInsight.objects.filter(
            owner=owner,
            label__in=[
                TrendInsight.TrendLabel.WORSENING,
                TrendInsight.TrendLabel.FLUCTUATING,
            ],
        ).order_by("label", "biomarker_name")[:5]
    ]


def _upcoming_reminders(owner) -> list[dict]:
    schedules = (
        MedicationSchedule.objects.filter(
            medication__owner=owner,
            reminder_status__in=[
                MedicationSchedule.ReminderStatus.PLANNED,
                MedicationSchedule.ReminderStatus.ACTIVE,
            ],
        )
        .select_related("medication")
        .order_by("end_date", "id")[:5]
    )
    return [
        {
            "id": schedule.id,
            "medicine": schedule.medication.brand_name,
            "dosage": schedule.dosage,
            "frequency": schedule.frequency,
            "timing": schedule.timing,
            "reminder_status": schedule.reminder_status,
        }
        for schedule in schedules
    ]


def _recent_timeline(owner) -> list[dict]:
    return [
        {
            "id": event.id,
            "event_type": event.event_type,
            "title": event.title,
            "summary": event.summary,
            "event_date": event.event_date,
            "tags": event.tags[:6],
            "metadata": event.metadata or {},
        }
        for event in TimelineEvent.objects.filter(owner=owner).order_by("-event_date", "-created_at")[:6]
    ]


def _ranked_alerts(owner) -> list[dict]:
    alerts = []
    for warning in (
        MedicationWarning.objects.filter(
            analysis__owner=owner,
            severity__in=[
                MedicationWarning.Severity.CRITICAL,
                MedicationWarning.Severity.HIGH,
                MedicationWarning.Severity.MODERATE,
            ],
        )
        .select_related("medication", "analysis")
        .prefetch_related("medication__schedules")
        .order_by("-created_at")[:12]
    ):
        rx_lifecycle = (warning.analysis.analysis_payload or {}).get("user_lifecycle") or {}
        if rx_lifecycle.get("status") in {"completed", "stopped"}:
            continue
        if warning.medication:
            med_sched = warning.medication.schedules.first()
            med_plan = (med_sched.notification_plan or {}) if med_sched else {}
            if med_plan.get("user_status") in {"completed", "stopped"}:
                continue
        alerts.append(
            {
                "priority": _severity_priority(warning.severity),
                "kind": "prescription_warning",
                "title": warning.title,
                "summary": warning.message,
                "severity": warning.severity,
            }
        )
        if len(alerts) >= 5:
            break
    for trend in TrendInsight.objects.filter(
        owner=owner,
        label__in=[
            TrendInsight.TrendLabel.WORSENING,
            TrendInsight.TrendLabel.FLUCTUATING,
        ],
    )[:5]:
        alerts.append(
            {
                "priority": 3 if trend.label == TrendInsight.TrendLabel.WORSENING else 2,
                "kind": "trend",
                "title": f"{trend.biomarker_name} trend",
                "summary": f"Trend label: {trend.label.replace('_', ' ')}.",
                "severity": trend.label,
            }
        )
    return sorted(alerts, key=lambda item: item["priority"], reverse=True)[:6]


def _suggestions(owner, profile: dict, latest_report: dict, latest_prescription: dict, alerts: list[dict]) -> list[dict]:
    suggestions = []
    if not profile.get("exists"):
        suggestions.append(
            {
                "title": "Complete your health profile",
                "reason": "The assistant works better with age, allergies, conditions, and consent settings.",
                "action": "/profile",
            }
        )
    if latest_report:
        suggestions.append(
            {
                "title": "Review latest report findings",
                "reason": "Recent biomarkers can guide doctor discussion prompts.",
                "action": "/reports",
            }
        )
    if latest_prescription:
        suggestions.append(
            {
                "title": "Check prescription warnings",
                "reason": "Medication safety prompts can change with allergies and duplicate ingredients.",
                "action": "/prescriptions",
            }
        )
    if alerts:
        suggestions.append(
            {
                "title": "Ask the assistant to summarize top alerts",
                "reason": "The assistant can organize trend and medication prompts into a concise agenda.",
                "action": "/hub",
            }
        )
    return suggestions[:5]


def _severity_priority(severity: str) -> int:
    return {
        MedicationWarning.Severity.CRITICAL: 5,
        MedicationWarning.Severity.HIGH: 4,
        MedicationWarning.Severity.MODERATE: 3,
        MedicationWarning.Severity.LOW: 2,
        MedicationWarning.Severity.INFO: 1,
    }.get(severity, 0)
