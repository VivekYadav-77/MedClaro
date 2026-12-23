from __future__ import annotations

import json
import logging
import mimetypes
from pathlib import Path
import re
from typing import TypeVar
import xml.etree.ElementTree as ET
import zipfile

from google import genai
from google.genai import types
from pydantic import BaseModel

from documents.models import MedicalDocument

from .gemini_config import GEMINI_MODULES


logger = logging.getLogger(__name__)
T = TypeVar("T", bound=BaseModel)

BINARY_MIME_TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}

DOCX_EXTENSIONS = {".docx"}
UNSUPPORTED_DOC_EXTENSIONS = {".doc"}

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class GeminiServiceError(RuntimeError):
    """Raised when document loading or Gemini structured generation fails."""


def build_document_parts(document: MedicalDocument) -> list[types.Part]:
    """Read a MedicalDocument file into Gemini Part objects."""
    if not document.file:
        raise GeminiServiceError("This document has no attached file to analyze.")

    extension = Path(document.original_filename or document.file.name).suffix.lower()

    if extension in UNSUPPORTED_DOC_EXTENSIONS:
        raise GeminiServiceError(
            "Legacy .doc files cannot be parsed directly. Upload a PDF, image, or .docx file instead."
        )

    try:
        with document.file.open("rb") as handle:
            raw_bytes = handle.read()
    except OSError as exc:
        raise GeminiServiceError(
            f"Could not read the uploaded file '{document.original_filename}' from storage."
        ) from exc

    if not raw_bytes:
        raise GeminiServiceError("The uploaded file is empty and cannot be analyzed.")

    if extension in DOCX_EXTENSIONS:
        extracted_text = _extract_docx_text(raw_bytes)
        if not extracted_text.strip():
            raise GeminiServiceError(
                "No readable text was found inside the uploaded .docx document."
            )
        return [types.Part.from_text(text=f"DOCUMENT TEXT ({document.original_filename}):\n{extracted_text}")]

    mime_type = BINARY_MIME_TYPES.get(extension) or _resolve_mime_type(document, extension)
    if mime_type not in set(BINARY_MIME_TYPES.values()):
        raise GeminiServiceError(
            f"Unsupported file format '{extension or mime_type}' for AI parsing. Use PDF, PNG, JPG, WEBP, or DOCX."
        )

    return [types.Part.from_bytes(data=raw_bytes, mime_type=mime_type)]


def generate_structured(
    *,
    module_name: str,
    document: MedicalDocument,
    prompt: str,
    schema: type[T],
    system_instruction: str | None = None,
    temperature: float = 0.1,
) -> tuple[T, str]:
    """Call Gemini with document content and return a validated Pydantic model + model name."""
    config = GEMINI_MODULES[module_name]
    api_key = config.api_key
    model_name = config.model

    if not api_key:
        raise GeminiServiceError(
            f"Gemini API key is not configured ({config.api_key_env}). "
            "Add it to backend/.env and restart the server."
        )

    document_parts = build_document_parts(document)
    contents = [*document_parts, types.Part.from_text(text=prompt)]

    client = genai.Client(api_key=api_key)
    gen_config = types.GenerateContentConfig(
        response_mime_type="application/json",
        response_schema=schema,
        temperature=temperature,
        system_instruction=system_instruction,
    )

    try:
        response = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=gen_config,
        )
    except Exception as exc:
        logger.exception("Gemini call failed for module=%s document_id=%s", module_name, document.id)
        raise GeminiServiceError(
            f"AI analysis service error ({type(exc).__name__}): {exc}"
        ) from exc

    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, schema):
        return parsed, model_name
    if isinstance(parsed, BaseModel):
        return schema.model_validate(parsed.model_dump()), model_name
    if isinstance(parsed, dict):
        return schema.model_validate(parsed), model_name

    raw_text = (getattr(response, "text", None) or "").strip()
    if not raw_text:
        raise GeminiServiceError(
            "Gemini returned an empty response for this document. Please try again."
        )

    cleaned = _strip_json_fences(raw_text)
    try:
        return schema.model_validate_json(cleaned), model_name
    except Exception as exc:
        try:
            payload = json.loads(cleaned)
            return schema.model_validate(payload), model_name
        except Exception:
            logger.warning(
                "Gemini JSON validation failed for module=%s document_id=%s: %s",
                module_name,
                document.id,
                raw_text[:400],
            )
            raise GeminiServiceError(
                "Gemini returned data that did not match the expected medical schema. Please retry."
            ) from exc


def build_patient_context(owner) -> str:
    """Summarize consented health profile fields for personalized educational context."""
    profile = getattr(owner, "health_profile", None)
    if not profile or not profile.privacy_consent:
        return "No consented patient profile context available."

    lines: list[str] = []
    demographics = []
    if profile.age is not None:
        demographics.append(f"Age: {profile.age}")
    if profile.gender:
        demographics.append(f"Gender: {profile.gender}")
    if profile.height_cm:
        demographics.append(f"Height: {profile.height_cm} cm")
    if profile.weight_kg:
        demographics.append(f"Weight: {profile.weight_kg} kg")
    if profile.blood_group:
        demographics.append(f"Blood group: {profile.blood_group}")
    if demographics:
        lines.append("Patient details: " + ", ".join(demographics))

    if profile.food_preference:
        lines.append(f"Food preference: {profile.food_preference}")
    if profile.preferred_language:
        lines.append(f"Preferred explanation language: {profile.preferred_language}")
    if profile.smoking and profile.smoking != "prefer_not_to_say":
        lines.append(f"Smoking: {profile.smoking}")
    if profile.alcohol and profile.alcohol != "prefer_not_to_say":
        lines.append(f"Alcohol: {profile.alcohol}")
    if profile.exercise:
        lines.append(f"Exercise: {profile.exercise}")
    if profile.sleep_hours:
        lines.append(f"Sleep hours: {profile.sleep_hours}")
    if profile.pregnancy_status:
        lines.append(f"Pregnancy status: {profile.pregnancy_status}")

    allergies = list(profile.allergies.values_list("name", "severity", "reaction"))
    if allergies:
        formatted = [
            f"{name}" + (f" ({sev})" if sev else "") + (f" - {rxn}" if rxn else "")
            for name, sev, rxn in allergies
        ]
        lines.append("Recorded allergies: " + "; ".join(formatted))

    conditions = list(profile.known_conditions.values_list("name", "status"))
    if conditions:
        formatted = [f"{name}" + (f" ({status})" if status else "") for name, status in conditions]
        lines.append("Known conditions: " + "; ".join(formatted))

    family_history = list(profile.family_history.values_list("relation", "condition"))
    if family_history:
        formatted = [f"{rel}: {cond}" for rel, cond in family_history]
        lines.append("Family history: " + "; ".join(formatted))

    return "\n".join(lines) if lines else "No consented patient profile context available."


def _extract_docx_text(raw_bytes: bytes) -> str:
    from io import BytesIO

    try:
        with zipfile.ZipFile(BytesIO(raw_bytes)) as archive:
            xml_bytes = archive.read("word/document.xml")
    except (zipfile.BadZipFile, KeyError) as exc:
        raise GeminiServiceError("Could not read text from the uploaded .docx file.") from exc

    root = ET.fromstring(xml_bytes)
    paragraphs: list[str] = []
    for paragraph in root.iter(f"{W_NS}p"):
        texts = [node.text for node in paragraph.iter(f"{W_NS}t") if node.text]
        if texts:
            paragraphs.append("".join(texts))
    return "\n".join(paragraphs)


def _resolve_mime_type(document: MedicalDocument, extension: str) -> str:
    if document.content_type:
        return document.content_type.split(";")[0].strip().lower()
    guessed, _ = mimetypes.guess_type(document.original_filename or extension)
    return (guessed or "").lower()


def _strip_json_fences(raw_text: str) -> str:
    fenced = re.match(r"^```(?:json)?\s*(.*?)\s*```$", raw_text, flags=re.DOTALL | re.IGNORECASE)
    if fenced:
        return fenced.group(1).strip()
    return raw_text
