from __future__ import annotations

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

from .models import BiomarkerResult, ReportAnalysis


PROMPT_VERSION = "report-analysis-v3-gemini"
DISCLAIMER = (
    "This AI report analysis is educational support and is not a diagnosis. "
    "Use it to prepare questions for a qualified clinician, especially for "
    "abnormal, worsening, or urgent symptoms."
)

SYSTEM_INSTRUCTION = (
    "You are MedClaro's clinical document extraction and patient-communication engine. "
    "Extract ONLY biomarkers and values actually present in the attached medical report. "
    "Never invent lab results or diagnose a disease. Write clearly, calmly, and empathetically "
    "as educational discussion points for a qualified clinician. Respect the patient's dietary "
    "preference, known conditions, age, sex, and preferred explanation language when provided."
)


class BiomarkerExplanationsSchema(BaseModel):
    explain_to_grandma: str = Field(
        description="1-2 warm, everyday sentences using simple analogies and zero medical jargon."
    )
    simple: str = Field(
        description="1-2 plain-language sentences stating the exact value, reference range, and whether it looks normal or off."
    )
    detailed: str = Field(
        description="2-3 clear sentences explaining what the marker measures and common non-diagnostic factors that affect it."
    )
    medical_student: str = Field(
        description="Concise technical interpretation noting physiological context, differentials to consider, and confirmatory labs."
    )
    doctor_mode: str = Field(
        description="Ultra-concise telegraphic clinical line: code/name, value+unit, ref range, flag, and key clinical consideration."
    )


class ExtractedBiomarkerSchema(BaseModel):
    name: str
    code: str = ""
    value: str
    unit: str = ""
    normal_range: str = ""
    status: Literal["low", "normal", "high", "critical", "unknown"] = "unknown"
    severity: int = Field(
        ge=0,
        le=4,
        description="0=normal, 1=borderline/mildly abnormal, 2=clearly high/low needing follow-up, 3=markedly abnormal, 4=critical/urgent",
    )
    summary: str = ""
    explanations: BiomarkerExplanationsSchema
    recommendations: list[str] = Field(default_factory=list)


class ReportExtractionSchema(BaseModel):
    overall_summary: str = Field(
        default="",
        description="2-3 warm, plain-English sentences answering 'How do my results look overall?' referencing the main pattern.",
    )
    priority_actions: list[str] = Field(
        default_factory=list,
        description="Top 3 concrete, prioritized next steps for the patient.",
    )
    key_findings: list[str] = Field(default_factory=list)
    food_guidance: list[str] = Field(default_factory=list)
    lifestyle_guidance: list[str] = Field(default_factory=list)
    doctor_prompts: list[str] = Field(default_factory=list)
    safety_review_notes: list[str] = Field(default_factory=list)
    biomarkers: list[ExtractedBiomarkerSchema] = Field(default_factory=list)


VALID_MARKER_STATUSES = {
    choice.value for choice in BiomarkerResult.MarkerStatus
}

SEVERITY_PENALTIES = {0: 0, 1: 4, 2: 10, 3: 20, 4: 35}


def run_report_analysis(document: MedicalDocument, owner) -> ReportAnalysis:
    analysis = ReportAnalysis.objects.create(
        owner=owner,
        document=document,
        status=ReportAnalysis.ProcessingStatus.PROCESSING,
        model_name=GEMINI_MODULES["report_analysis"].model,
        prompt_version=PROMPT_VERSION,
        source_document_reference=document.original_filename,
        disclaimer=DISCLAIMER,
    )

    patient_context = build_patient_context(owner)
    prompt = _build_prompt(document, patient_context)

    try:
        extracted, model_name = generate_structured(
            module_name="report_analysis",
            document=document,
            prompt=prompt,
            schema=ReportExtractionSchema,
            system_instruction=SYSTEM_INSTRUCTION,
        )
    except GeminiServiceError as exc:
        _mark_analysis_failed(analysis, str(exc))
        raise

    return _persist_analysis(analysis, extracted, model_name)


@transaction.atomic
def _persist_analysis(
    analysis: ReportAnalysis,
    extracted: ReportExtractionSchema,
    model_name: str,
) -> ReportAnalysis:
    biomarkers = extracted.biomarkers
    if not biomarkers:
        message = (
            "No lab biomarkers could be extracted from this document. "
            "Check that the file is a clear, readable lab report."
        )
        _mark_analysis_failed(analysis, message)
        raise GeminiServiceError(message)

    normalized_markers = [_normalize_marker(marker) for marker in biomarkers]
    # Sort abnormal / highest severity first so the most actionable rows lead.
    normalized_markers.sort(key=lambda item: (-item["severity"], item["name"].lower()))

    status_counts = _count_statuses(normalized_markers)
    health_score = _score_from_markers(normalized_markers)
    health_status = _status_from_markers(normalized_markers)
    score_explanation = _score_explanation(status_counts, len(normalized_markers))
    high_markers = [item for item in normalized_markers if item["severity"] >= 2]
    safety_required = bool(high_markers or health_status == ReportAnalysis.HealthStatus.CRITICAL)

    overall_summary = (
        extracted.overall_summary.strip()
        or _fallback_summary(status_counts, normalized_markers)
    )
    priority_actions = _clean_str_list(extracted.priority_actions)[:3]
    if not priority_actions:
        priority_actions = _clean_str_list(extracted.doctor_prompts)[:3]

    analysis.model_name = model_name
    analysis.health_score = health_score
    analysis.health_status = health_status
    analysis.status = ReportAnalysis.ProcessingStatus.COMPLETED
    analysis.key_findings = _clean_str_list(extracted.key_findings) or [
        f"Extracted {len(normalized_markers)} biomarkers from {analysis.source_document_reference}."
    ]
    analysis.food_guidance = _clean_str_list(extracted.food_guidance)
    analysis.lifestyle_guidance = _clean_str_list(extracted.lifestyle_guidance)
    analysis.doctor_prompts = _clean_str_list(extracted.doctor_prompts)
    analysis.safety_review_required = safety_required
    analysis.safety_review_notes = _safety_notes(
        health_status,
        high_markers,
        _clean_str_list(extracted.safety_review_notes),
    )
    analysis.analysis_payload = {
        "schema_version": "2026-12-23-v3",
        "source": "gemini_live",
        "model": model_name,
        "prompt_version": PROMPT_VERSION,
        "source_document_id": analysis.document_id,
        "source_document_filename": analysis.source_document_reference,
        "extracted_biomarker_count": len(normalized_markers),
        "overall_summary": overall_summary,
        "priority_actions": priority_actions,
        "status_counts": status_counts,
        "score_explanation": score_explanation,
        "explanation_levels": [
            "explain_to_grandma",
            "simple",
            "detailed",
            "medical_student",
            "doctor_mode",
        ],
    }
    analysis.failure_reason = ""
    analysis.completed_at = timezone.now()
    analysis.save()

    BiomarkerResult.objects.filter(analysis=analysis).delete()
    for index, marker in enumerate(normalized_markers, start=1):
        BiomarkerResult.objects.create(
            analysis=analysis,
            name=marker["name"],
            code=marker["code"],
            value=marker["value"],
            unit=marker["unit"],
            normal_range=marker["normal_range"],
            status=marker["status"],
            severity=marker["severity"],
            summary=marker["summary"],
            explanations=marker["explanations"],
            recommendations=marker["recommendations"],
            sort_order=index,
        )

    analysis.document.status = MedicalDocument.ProcessingStatus.ANALYZED
    analysis.document.failure_reason = ""
    analysis.document.analysis_handoff = {
        **analysis.document.analysis_handoff,
        "ready_for": "report_analysis",
        "status": "analyzed",
        "source": "gemini_live",
        "latest_report_analysis_id": analysis.id,
    }
    analysis.document.save(
        update_fields=["status", "failure_reason", "analysis_handoff", "updated_at"]
    )
    return analysis


def _mark_analysis_failed(analysis: ReportAnalysis, reason: str) -> None:
    analysis.status = ReportAnalysis.ProcessingStatus.FAILED
    analysis.failure_reason = reason
    analysis.save(update_fields=["status", "failure_reason", "updated_at"])

    analysis.document.status = MedicalDocument.ProcessingStatus.FAILED
    analysis.document.failure_reason = reason
    analysis.document.analysis_handoff = {
        **analysis.document.analysis_handoff,
        "ready_for": "report_analysis",
        "status": "failed",
        "latest_report_analysis_id": analysis.id,
    }
    analysis.document.save(
        update_fields=["status", "failure_reason", "analysis_handoff", "updated_at"]
    )


def _build_prompt(document: MedicalDocument, patient_context: str) -> str:
    source_date = document.source_date.isoformat() if document.source_date else "Unknown"
    return (
        f"Analyze the attached medical lab report document.\n"
        f"Document title: {document.title}\n"
        f"Filename: {document.original_filename}\n"
        f"Recorded source date: {source_date}\n\n"
        f"Patient profile context (use for personalization, never override lab values):\n"
        f"{patient_context}\n\n"
        "Instructions:\n"
        "1. Extract EVERY single lab biomarker/test row present in the document — do NOT skip or omit normal rows (include all CBC, lipid, glycemic, thyroid, vitamin, liver, kidney, and electrolyte rows shown) — with exact value, unit, and printed reference range.\n"
        "2. Set `status` strictly to one of: low, normal, high, critical, unknown.\n"
        "3. Set `severity`: 0 for normal, 1 for borderline/mildly abnormal, 2 for clearly high/low needing follow-up, 3 for markedly abnormal, 4 for critical/urgent.\n"
        "4. Write `overall_summary` (2-3 calm, plain-English sentences answering 'How do my results look overall?') highlighting what is reassuring and what deserves attention.\n"
        "5. Write `priority_actions`: exactly 3 short, practical, ranked next steps tailored to the abnormal findings.\n"
        "6. Make the 5 explanation levels (`explain_to_grandma`, `simple`, `detailed`, `medical_student`, `doctor_mode`) clearly DIFFERENT in tone, vocabulary, and depth — never repeat the same sentence across levels.\n"
        "7. Make `food_guidance` concrete and tailored to the patient's food preference (e.g., if vegetarian, suggest only vegetarian sources — never recommend fish/meat). Avoid vague filler like 'eat a balanced diet'.\n"
        "8. Tie EVERY `doctor_prompts` question directly to specific abnormal markers and exact numeric values from this report (e.g., 'With LDL at 154 mg/dL and HbA1c at 6.1%, should I repeat both in 3 months?').\n"
        "9. Keep every biomarker `summary` under 240 characters."
    )


def _normalize_marker(marker: ExtractedBiomarkerSchema) -> dict:
    status = marker.status.lower().strip()
    if status not in VALID_MARKER_STATUSES:
        status = BiomarkerResult.MarkerStatus.UNKNOWN

    severity = max(0, min(4, int(marker.severity)))
    if status == BiomarkerResult.MarkerStatus.NORMAL:
        severity = 0
    elif status == BiomarkerResult.MarkerStatus.CRITICAL and severity < 3:
        severity = 4
    elif status in {BiomarkerResult.MarkerStatus.LOW, BiomarkerResult.MarkerStatus.HIGH} and severity == 0:
        severity = 1

    explanations = {
        "explain_to_grandma": marker.explanations.explain_to_grandma.strip(),
        "simple": marker.explanations.simple.strip(),
        "detailed": marker.explanations.detailed.strip(),
        "medical_student": marker.explanations.medical_student.strip(),
        "doctor_mode": marker.explanations.doctor_mode.strip(),
    }

    return {
        "name": marker.name.strip()[:160],
        "code": marker.code.strip()[:80],
        "value": marker.value.strip()[:80],
        "unit": marker.unit.strip()[:40],
        "normal_range": marker.normal_range.strip()[:120],
        "status": status,
        "severity": severity,
        "summary": marker.summary.strip()[:255],
        "explanations": explanations,
        "recommendations": _clean_str_list(marker.recommendations),
    }


def _count_statuses(markers: list[dict]) -> dict[str, int]:
    counts = {"normal": 0, "low": 0, "high": 0, "critical": 0, "unknown": 0}
    for marker in markers:
        key = marker["status"] if marker["status"] in counts else "unknown"
        counts[key] += 1
    return counts


def _score_from_markers(markers: list[dict]) -> int:
    penalty = sum(SEVERITY_PENALTIES.get(item["severity"], 0) for item in markers)
    return max(0, min(100, 100 - penalty))


def _score_explanation(status_counts: dict[str, int], total: int) -> str:
    normal = status_counts["normal"]
    off = status_counts["low"] + status_counts["high"] + status_counts["critical"]
    if off == 0:
        return f"All {total} extracted markers are within expected reference ranges."
    parts = [f"{normal} normal"]
    if status_counts["high"]:
        parts.append(f"{status_counts['high']} high")
    if status_counts["low"]:
        parts.append(f"{status_counts['low']} low")
    if status_counts["critical"]:
        parts.append(f"{status_counts['critical']} critical")
    return f"Based on {total} extracted markers ({', '.join(parts)})."


def _fallback_summary(status_counts: dict[str, int], markers: list[dict]) -> str:
    abnormal = [m["name"] for m in markers if m["status"] in {"high", "low", "critical"}][:3]
    if not abnormal:
        return (
            f"All {status_counts['normal']} extracted markers look within normal reference ranges. "
            "Continue routine follow-up with your doctor as advised."
        )
    return (
        f"{status_counts['normal']} of {len(markers)} markers look normal. "
        f"{', '.join(abnormal)} are outside the typical range and are worth discussing with your doctor."
    )


def _status_from_markers(markers: list[dict]) -> str:
    max_severity = max((item["severity"] for item in markers), default=0)
    if max_severity >= 3:
        return ReportAnalysis.HealthStatus.CRITICAL
    if max_severity >= 1:
        return ReportAnalysis.HealthStatus.NEEDS_ATTENTION
    return ReportAnalysis.HealthStatus.GOOD


def _safety_notes(health_status: str, high_markers: list[dict], extra_notes: list[str]) -> list[str]:
    notes = [
        "Avoided diagnosis language and framed findings as discussion points.",
        "Included clinician follow-up prompts tied to abnormal markers.",
    ]
    if health_status == ReportAnalysis.HealthStatus.CRITICAL:
        notes.append("Critical marker detected — advise urgent medical review.")
    elif high_markers:
        notes.append(
            f"{len(high_markers)} moderate-to-high abnormal marker(s) flagged for follow-up review."
        )
    for note in extra_notes:
        if note not in notes:
            notes.append(note)
    return notes


def _clean_str_list(items: list[str]) -> list[str]:
    return [item.strip() for item in items if isinstance(item, str) and item.strip()]
