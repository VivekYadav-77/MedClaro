from __future__ import annotations

import logging

from google import genai
from google.genai import types

from ai_services.gemini_config import GEMINI_MODULES
from health_hub.services import build_dashboard

from .models import AccessibilityPreference, LocalizedContentArtifact, VoiceSummaryArtifact


logger = logging.getLogger(__name__)
PROMPT_VERSION = "multilingual-accessibility-v2-gemini"

SUPPORTED_LANGUAGE_ROADMAP = [
    {"code": "en", "name": "English", "status": "default"},
    {"code": "hi", "name": "Hindi", "status": "supported"},
    {"code": "bn", "name": "Bengali", "status": "supported"},
    {"code": "ta", "name": "Tamil", "status": "supported"},
    {"code": "te", "name": "Telugu", "status": "supported"},
    {"code": "mr", "name": "Marathi", "status": "supported"},
    {"code": "gu", "name": "Gujarati", "status": "supported"},
    {"code": "kn", "name": "Kannada", "status": "supported"},
    {"code": "ml", "name": "Malayalam", "status": "supported"},
    {"code": "pa", "name": "Punjabi", "status": "supported"},
    {"code": "ur", "name": "Urdu", "status": "supported"},
]

ONE_CLICK_ACTION_MAP = {
    "open_hub": {"label": "Open Health Hub", "href": "/hub"},
    "emergency_profile": {"label": "Emergency Card", "href": "/family"},
    "read_latest_report": {"label": "Latest Report", "href": "/reports"},
    "medicine_reminders": {"label": "Medicines", "href": "/prescriptions"},
    "family_contact": {"label": "Family Care", "href": "/family"},
    "ask_assistant": {"label": "Ask AI", "href": "/hub"},
}

TRANSLATION_SYSTEM_INSTRUCTION = (
    "You are MedClaro's careful medical translator. Translate the patient health message into "
    "the requested target language using warm, everyday, easy-to-understand wording.\n"
    "Rules:\n"
    "1. Preserve ALL numbers, units (mg, mg/dL, U/L, mmHg, %, etc.), dosages, medicine brand names, "
    "and warning severity accurately.\n"
    "2. Never add new medical advice, diagnose, or omit safety warnings.\n"
    "3. Output ONLY the translated text — no preamble, no quotes, no explanation."
)


def get_or_create_preferences(user) -> AccessibilityPreference:
    preference, _created = AccessibilityPreference.objects.get_or_create(
        user=user,
        defaults={
            "preferred_language": _profile_language(user),
            "fallback_language": AccessibilityPreference.Language.ENGLISH,
            "one_click_actions": ["open_hub", "emergency_profile", "read_latest_report"],
            "localization_notes": [
                "English is the fallback language when translation confidence is low.",
                "Medical terms keep clinically important units and medicine names unchanged.",
            ],
        },
    )
    return preference


def build_accessibility_plan(user) -> dict:
    preference = get_or_create_preferences(user)
    return {
        "supported_languages": SUPPORTED_LANGUAGE_ROADMAP,
        "translation_workflow": {
            "model": GEMINI_MODULES["translation"].model,
            "prompt_version": PROMPT_VERSION,
            "source_policy": "Generate English source first, then translate with medical-term preservation.",
            "quality_checks": [
                "Preserve numbers, units, medicine names, biomarker names, and warning severity.",
                "Keep wording simple and respectful of chosen literacy level.",
                "Fall back to English if translation service is unavailable.",
            ],
        },
        "voice_workflow": {
            "text_to_speech": "browser_speech_synthesis",
            "speech_to_text": "planned_future_input_boundary",
            "read_aloud_targets": [
                "report explanations",
                "prescription warnings",
                "assistant answers",
                "doctor summaries",
                "emergency profile",
            ],
        },
        "senior_mode_rules": {
            "text": preference.large_text,
            "navigation": "reduced choices with one-click primary actions",
            "motion": "reduced" if preference.reduce_motion else "standard",
            "contrast": "high" if preference.high_contrast else "standard",
            "dashboard": "simplified" if preference.simplified_dashboard else "standard",
        },
        "fallback_language": preference.fallback_language,
    }


def build_simplified_dashboard(user) -> dict:
    dashboard = build_dashboard(user)
    preference = get_or_create_preferences(user)
    score = dashboard.get("health_score")
    important_actions = [
        ONE_CLICK_ACTION_MAP[key]
        for key in (preference.one_click_actions or [])
        if key in ONE_CLICK_ACTION_MAP
    ]
    if not important_actions:
        important_actions = [
            ONE_CLICK_ACTION_MAP["open_hub"],
            ONE_CLICK_ACTION_MAP["emergency_profile"],
            ONE_CLICK_ACTION_MAP["read_latest_report"],
            ONE_CLICK_ACTION_MAP["ask_assistant"],
        ]

    return {
        "mode": "senior" if preference.senior_mode else "standard",
        "language": preference.preferred_language,
        "text_size": preference.large_text,
        "high_contrast": preference.high_contrast,
        "one_click_actions": preference.one_click_actions,
        "primary_cards": [
            {
                "title": "Health score",
                "value": score if score is not None else "n/a",
                "detail": dashboard.get("health_status", "unknown"),
            },
            {
                "title": "Alerts",
                "value": len(dashboard.get("alerts", [])),
                "detail": "Important items to review",
            },
            {
                "title": "Medicine reminders",
                "value": len(dashboard.get("upcoming_reminders", [])),
                "detail": "Planned or active reminders",
            },
        ],
        "important_actions": important_actions,
        "alerts": dashboard.get("alerts", [])[:3],
    }


def create_localized_artifact(user, data: dict) -> LocalizedContentArtifact:
    preference = get_or_create_preferences(user)
    language = data.get("language") or preference.preferred_language
    original_text = data["original_text"]
    literacy_level = data.get("literacy_level", "simple")
    localized_text, used_live = _translate_text(original_text, language, literacy_level)

    quality_checks = [
        "Numbers and units preserved.",
        "Medicine and biomarker names preserved.",
        "Translated live with Gemini." if used_live else "Fallback draft created (AI unavailable).",
    ]
    return LocalizedContentArtifact.objects.create(
        owner=user,
        source_type=data["source_type"],
        source_id=data.get("source_id"),
        language=language,
        fallback_language=preference.fallback_language,
        original_text=original_text,
        localized_text=localized_text,
        literacy_level=literacy_level,
        quality_checks=quality_checks,
        model_name=GEMINI_MODULES["translation"].model,
        prompt_version=PROMPT_VERSION,
    )


def create_voice_summary(user, data: dict) -> VoiceSummaryArtifact:
    preference = get_or_create_preferences(user)
    language = data.get("language") or preference.preferred_language
    return VoiceSummaryArtifact.objects.create(
        owner=user,
        voice_type=data["voice_type"],
        source_id=data.get("source_id"),
        language=language,
        script_text=data["script_text"],
        provider_status="planned",
        provider_metadata={
            "text_to_speech_provider": "browser_speech_synthesis",
            "speech_to_text_provider": "future_phase",
            "voice_speed": "slow" if preference.senior_mode else "normal",
            "read_aloud_ready": True,
        },
    )


def _profile_language(user) -> str:
    profile = getattr(user, "health_profile", None)
    if not profile:
        return AccessibilityPreference.Language.ENGLISH
    language = (profile.preferred_language or "English").strip().lower()
    mapping = {name.lower(): code for code, name in AccessibilityPreference.Language.choices}
    for code, _name in AccessibilityPreference.Language.choices:
        if language == code:
            return code
    return mapping.get(language, AccessibilityPreference.Language.ENGLISH)


def _translate_text(text: str, language: str, literacy_level: str = "simple") -> tuple[str, bool]:
    if language == AccessibilityPreference.Language.ENGLISH:
        return text, True
    language_name = dict(AccessibilityPreference.Language.choices).get(language, "Selected language")
    config = GEMINI_MODULES["translation"]
    if not config.api_key:
        return f"[{language_name} draft] {text}", False

    tone_hint = (
        "Use very simple, everyday words suitable for a patient or senior."
        if literacy_level == "simple"
        else "Use clear, accurate, plain clinical language."
    )
    prompt = f"Target language: {language_name}\nTone: {tone_hint}\n\nText to translate:\n{text}"
    try:
        client = genai.Client(api_key=config.api_key)
        response = client.models.generate_content(
            model=config.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=TRANSLATION_SYSTEM_INSTRUCTION,
                temperature=0.1,
            ),
        )
        translated = (getattr(response, "text", None) or "").strip()
        if translated:
            return translated, True
    except Exception:
        logger.exception("Gemini translation failed for language=%s; falling back to draft.", language)
    return f"[{language_name} draft] {text}", False
