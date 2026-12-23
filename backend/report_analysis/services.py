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


PROMPT_VERSION = "report-analysis-v2-gemini"
DISCLAIMER = (
    "This AI report analysis is educational support and is not a diagnosis. "
    "Use it to prepare questions for a qualified clinician, especially for "
    "abnormal, worsening, or urgent symptoms."
)

SYSTEM_INSTRUCTION = (
    "You are MedClaro's clinical document extraction and educational explanation engine. "
    "Extract ONLY biomarkers and values actually present in the attached medical report. "
    "Never invent lab results or diagnose a disease. Frame findings as educational "
    "discussion points for a qualified clinician. Always respect the patient's dietary "
    "preference and preferred explanation language when provided."
)


class BiomarkerExplanationsSchema(BaseModel):
    explain_to_grandma: str = Field(description="Warm, jargon-free explanation anyone can understand.")
    simple: str = Field(description="Short plain-language explanation referencing value and range.")
    detailed: str = Field(description="Clear clinical meaning and common non-diagnostic factors.")
    medical_student: str = Field(description="Interpretation context, differentials to consider, follow-up labs.")
    doctor_mode: str = Field(description="Concise structured clinical summary with value, range, and status.")


class ExtractedBiomarkerSchema(BaseModel):
    name: str
    code: str = ""
    value: str
    unit: str = ""
    normal_range: str = ""
    status: Literal["low", "normal", "high", "critical", "unknown"] = "unknown"
    severity: int = Field(ge=0, le=4, description="0=normal, 1=mild/borderline, 2=moderate abnormal, 3=high concern, 4=critical")
    summary: str = ""
    explanations: BiomarkerExplanationsSchema
    recommendations: list[str] = Field(default_factory=list)


class ReportExtractionSchema(BaseModel):
    key_findings: list[str] = Field(default_factory=list)
    food_guidance: list[str] = Field(default_factory=list)
    lifestyle_guidance: list[str] = Field(default_factory=list)
    doctor_prompts: list[str] = Field(default_factory=list)
    safety_review_notes: list[str] = Field(default_factory=list)
    biomarkers: list[ExtractedBiomarkerSchema] = Field(default_factory=list)


VALID_MARKER_STATUSES = {
    choice.value for choice in BiomarkerResult.MarkerStatus
}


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
    health_score = _score_from_markers(normalized_markers)
    health_status = _status_from_markers(normalized_markers)
    high_markers = [item for item in normalized_markers if item["severity"] >= 2]
    safety_required = bool(high_markers or health_status == ReportAnalysis.HealthStatus.CRITICAL)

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
        "schema_version": "2026-12-23",
        "source": "gemini_live",
        "model": model_name,
        "prompt_version": PROMPT_VERSION,
        "source_document_id": analysis.document_id,
        "source_document_filename": analysis.source_document_reference,
        "extracted_biomarker_count": len(normalized_markers),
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
        f"Patient profile context (use only for personalization, never override lab values):\n"
        f"{patient_context}\n\n"
        "Instructions:\n"
        "1. Extract EVERY single lab biomarker/test row present in the document — do NOT skip or omit normal rows (include all CBC, lipid, glycemic, thyroid, vitamin, liver, kidney, and electrolyte rows shown) — with exact value, unit, and printed reference range.\n"
        "2. Set `status` strictly to one of: low, normal, high, critical, unknown.\n"
        "3. Set `severity`: 0 for normal, 1 for borderline/mildly abnormal, 2 for clearly high/low needing follow-up, 3 for markedly abnormal, 4 for critical/urgent.\n"
        "4. Populate all 5 explanation levels (explain_to_grandma, simple, detailed, medical_student, doctor_mode) for every biomarker.\n"
        "5. Provide concise, non-diagnostic `key_findings`, `food_guidance`, `lifestyle_guidance`, `doctor_prompts`, and `safety_review_notes`.\n"
        "6. Keep every `summary` under 240 characters."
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


def _score_from_markers(markers: list[dict]) -> int:
    penalty = sum(item["severity"] * 8 for item in markers)
    return max(0, min(100, 100 - penalty))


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
        "Included clinician follow-up prompts for abnormal markers.",
    ]
    if health_status == ReportAnalysis.HealthStatus.CRITICAL:
        notes.append("Critical marker detected — advise urgent medical review.")
    elif high_markers:
        notes.append(
            f"{len(high_markers)} moderate-to-high abnormal marker(s) triggered safety review metadata."
        )
    for note in extra_notes:
        if note not in notes:
            notes.append(note)
    return notes


def _clean_str_list(items: list[str]) -> list[str]:
    return [item.strip() for item in items if isinstance(item, str) and item.strip()]
