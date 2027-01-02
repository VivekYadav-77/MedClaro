"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Eye,
  Gauge,
  Languages,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Type,
  Volume2,
  Zap
} from "lucide-react";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { ToastNotice } from "@/components/toast-provider";
import { ReadAloudButton } from "@/components/analysis-helpers";
import { AccessibilityPreference, useAccessibilityPreferences } from "@/lib/accessibility";
import { apiGet, apiJson } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type TabKey = "display" | "language" | "voice";

type SupportedLanguage = { code: string; name: string; status: string };

type AccessibilityPlan = {
  supported_languages: SupportedLanguage[];
};

type LocalizedArtifact = {
  id: number;
  source_type: string;
  language: string;
  original_text: string;
  localized_text: string;
  quality_checks: string[];
  created_at: string;
};

type VoiceArtifact = {
  id: number;
  voice_type: string;
  language: string;
  script_text: string;
  created_at: string;
};

const TEXT_SIZE_OPTIONS = [
  { value: "standard", label: "Standard" },
  { value: "large", label: "Large" },
  { value: "extra_large", label: "Extra Large" }
];

const SHORTCUT_OPTIONS = [
  { value: "open_hub", label: "Health Hub" },
  { value: "read_latest_report", label: "Latest Report" },
  { value: "medicine_reminders", label: "Medicines" },
  { value: "emergency_profile", label: "Emergency Card" },
  { value: "family_contact", label: "Family Care" },
  { value: "ask_assistant", label: "Ask AI" }
];

const TRANSLATE_SAMPLES = [
  "Take Metformin SR 500 mg once daily after dinner with water.",
  "Your LDL cholesterol is 154 mg/dL, slightly above target. Walk 30 minutes daily and ask your doctor.",
  "Avoid Amoxicillin because of your recorded severe allergy."
];

const SPEECH_LANG_MAP: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  bn: "bn-IN",
  ta: "ta-IN",
  te: "te-IN",
  mr: "mr-IN",
  gu: "gu-IN",
  kn: "kn-IN",
  ml: "ml-IN",
  pa: "pa-IN",
  ur: "ur-PK"
};

export default function AccessibilityPage() {
  const router = useRouter();
  const { isReady, isSignedIn, token } = useSession();
  const { preference, reload, updatePreference } = useAccessibilityPreferences();

  const [tab, setTab] = useState<TabKey>("display");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [languages, setLanguages] = useState<SupportedLanguage[]>([
    { code: "en", name: "English", status: "default" },
    { code: "hi", name: "Hindi", status: "supported" }
  ]);
  const [localized, setLocalized] = useState<LocalizedArtifact[]>([]);
  const [voiceHistory, setVoiceHistory] = useState<VoiceArtifact[]>([]);

  // Translator state
  const [sampleText, setSampleText] = useState(TRANSLATE_SAMPLES[0]);
  const [translating, setTranslating] = useState(false);
  const [copiedId, setCopiedId] = useState<string>("");

  // Real browser speech player state
  const [voiceText, setVoiceText] = useState(
    "Hello! Here is a calm, clear health summary. Your blood pressure is 126 over 82 and everything looks steady today."
  );
  const [voiceSpeed, setVoiceSpeed] = useState("1.0");
  const [speechState, setSpeechState] = useState<"idle" | "playing" | "paused">("idle");
  const [speechSupported, setSpeechSupported] = useState(false);
  const [savingScript, setSavingScript] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    setSpeechSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.allSettled([
      reload(),
      apiGet<AccessibilityPlan>("/accessibility/plan/", token),
      apiGet<LocalizedArtifact[]>("/accessibility/localized-content/", token),
      apiGet<VoiceArtifact[]>("/accessibility/voice-summaries/", token)
    ])
      .then(([, planRes, locRes, voiceRes]) => {
        if (planRes.status === "fulfilled" && planRes.value.supported_languages?.length) {
          setLanguages(planRes.value.supported_languages);
        }
        if (locRes.status === "fulfilled") setLocalized(locRes.value);
        if (voiceRes.status === "fulfilled") setVoiceHistory(voiceRes.value);
      })
      .catch(() => setError("Could not load accessibility settings."))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  const languageName = useMemo(
    () => languages.find((l) => l.code === preference.preferred_language)?.name ?? "English",
    [languages, preference.preferred_language]
  );

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? "" : prev)), 3200);
  }

  async function savePatch(patch: Partial<AccessibilityPreference>, successText = "Saved.") {
    setSaving(true);
    setError("");
    try {
      await updatePreference(patch);
      flash(successText);
    } catch {
      setError("Could not save your change.");
    } finally {
      setSaving(false);
    }
  }

  async function resetDefaults() {
    stopSpeech();
    await savePatch(
      {
        preferred_language: "en",
        fallback_language: "en",
        senior_mode: false,
        simplified_dashboard: false,
        large_text: "standard",
        high_contrast: false,
        reduce_motion: false,
        read_aloud_reports: false,
        voice_summaries: false,
        one_click_actions: ["open_hub", "emergency_profile", "read_latest_report"]
      },
      "Reset to default settings."
    );
  }

  async function handleTranslate() {
    if (!sampleText.trim()) return;
    setTranslating(true);
    setError("");
    try {
      const created = await apiJson<LocalizedArtifact>("/accessibility/localized-content/", {
        method: "POST",
        token,
        body: {
          source_type: "assistant",
          language: preference.preferred_language,
          original_text: sampleText.trim(),
          literacy_level: preference.senior_mode ? "simple" : "standard"
        }
      });
      setLocalized((prev) => [created, ...prev]);
      flash(`Translated into ${languageName}.`);
    } catch {
      setError("Could not translate right now. Please try again.");
    } finally {
      setTranslating(false);
    }
  }

  function startSpeech() {
    if (!speechSupported || !voiceText.trim()) return;
    const synth = window.speechSynthesis;
    if (speechState === "paused") {
      synth.resume();
      setSpeechState("playing");
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(voiceText);
    utterance.lang = SPEECH_LANG_MAP[preference.preferred_language] || "en-IN";
    utterance.rate = Number(voiceSpeed) || 1.0;
    utterance.onend = () => setSpeechState("idle");
    utterance.onerror = () => setSpeechState("idle");
    utteranceRef.current = utterance;
    setSpeechState("playing");
    synth.speak(utterance);
  }

  function pauseSpeech() {
    if (!speechSupported) return;
    window.speechSynthesis.pause();
    setSpeechState("paused");
  }

  function stopSpeech() {
    if (!speechSupported) return;
    window.speechSynthesis.cancel();
    setSpeechState("idle");
  }

  async function handleSaveScript() {
    if (!voiceText.trim()) return;
    setSavingScript(true);
    setError("");
    try {
      const saved = await apiJson<VoiceArtifact>("/accessibility/voice-summaries/", {
        method: "POST",
        token,
        body: {
          voice_type: "assistant_response",
          language: preference.preferred_language,
          script_text: voiceText.trim()
        }
      });
      setVoiceHistory((prev) => [saved, ...prev]);
      flash("Voice script saved.");
    } catch {
      setError("Could not save voice script.");
    } finally {
      setSavingScript(false);
    }
  }

  if (!isReady || loading) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-12">
        <LoadingState title="Loading access & language settings..." />
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-12">
        <UnauthorizedState
          action={
            <button
              className="min-h-11 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
              type="button"
              onClick={() => router.push("/signin")}
            >
              Sign in
            </button>
          }
        />
      </div>
    );
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "display", label: "Display & Comfort" },
    { key: "language", label: "Language & Translate" },
    { key: "voice", label: "Voice & Read-Aloud" }
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-claro-mint">
            Personalize MedClaro
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Access & Language
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Adjust text size, contrast, Senior Mode, language, and read-aloud voice. Changes apply everywhere right away.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void resetDefaults()}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          Reset defaults
        </button>
      </header>

      <ToastNotice tone="error" message={error} onDismiss={() => setError("")} />
      <ToastNotice tone="success" message={notice} onDismiss={() => setNotice("")} />

      {/* Live Preview Strip */}
      <section className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Live Preview · {preference.senior_mode ? "Senior Mode" : "Standard"} · {languageName} ·{" "}
            {preference.large_text.replaceAll("_", " ")}
          </p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            Everything looks steady today — Blood pressure 126/82 mmHg.
          </p>
        </div>
        <ReadAloudButton
          text="Everything looks steady today. Blood pressure 126 over 82 millimeters of mercury."
          language={preference.preferred_language}
          label="Test Voice"
        />
      </section>

      {/* Calm Underline Tabs */}
      <nav
        className="flex gap-6 overflow-x-auto border-b border-slate-200"
        role="tablist"
        aria-label="Accessibility settings"
      >
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={cn(
                "relative shrink-0 whitespace-nowrap pb-3 text-sm font-semibold transition",
                active ? "text-claro-blue" : "text-slate-500 hover:text-slate-800"
              )}
            >
              {item.label}
              {active ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-claro-blue" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: DISPLAY & COMFORT */}
      {tab === "display" ? (
        <div className="space-y-4">
          {/* Text Size Segmented Control */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-slate-900">
              <Type className="h-5 w-5 text-claro-blue" aria-hidden />
              <h2 className="text-base font-semibold">Text Size</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Scales headings, reports, medicines, and buttons across every page.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {TEXT_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void savePatch({ large_text: opt.value }, `Text size set to ${opt.label}.`)}
                  className={cn(
                    "min-h-12 rounded-2xl border px-3 text-sm font-semibold transition",
                    preference.large_text === opt.value
                      ? "border-claro-blue bg-blue-50 text-claro-blue"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  <span
                    className={
                      opt.value === "extra_large"
                        ? "text-lg"
                        : opt.value === "large"
                          ? "text-base"
                          : "text-sm"
                    }
                  >
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Smooth Global Toggle Switches */}
          <section className="divide-y divide-slate-100 rounded-3xl border border-slate-200/80 bg-white px-6 py-2 shadow-sm">
            <SwitchRow
              icon={<Gauge className="h-5 w-5 text-claro-blue" aria-hidden />}
              title="Senior Mode"
              description="Larger text, simpler sidebar menu, slower read-aloud voice, and easier buttons."
              checked={preference.senior_mode}
              onChange={(checked) =>
                void savePatch(
                  {
                    senior_mode: checked,
                    simplified_dashboard: checked,
                    large_text: checked && preference.large_text === "standard" ? "large" : preference.large_text
                  },
                  checked ? "Senior Mode turned on." : "Senior Mode turned off."
                )
              }
            />
            <SwitchRow
              icon={<Eye className="h-5 w-5 text-claro-blue" aria-hidden />}
              title="High Contrast"
              description="Sharper borders, darker secondary text, and stronger button contrast."
              checked={preference.high_contrast}
              onChange={(high_contrast) =>
                void savePatch({ high_contrast }, high_contrast ? "High contrast on." : "High contrast off.")
              }
            />
            <SwitchRow
              icon={<Zap className="h-5 w-5 text-claro-blue" aria-hidden />}
              title="Reduce Motion"
              description="Turns off animations and smooth scrolling for visual comfort."
              checked={preference.reduce_motion}
              onChange={(reduce_motion) =>
                void savePatch({ reduce_motion }, reduce_motion ? "Reduced motion on." : "Reduced motion off.")
              }
            />
            <SwitchRow
              icon={<Volume2 className="h-5 w-5 text-claro-blue" aria-hidden />}
              title="Read-Aloud Controls"
              description="Keep Listen buttons ready across reports, medicines, and summaries."
              checked={preference.read_aloud_reports}
              onChange={(checked) =>
                void savePatch(
                  { read_aloud_reports: checked, voice_summaries: checked || preference.voice_summaries },
                  "Read-aloud preference updated."
                )
              }
            />
          </section>

          {/* One-Click Shortcuts */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Quick Shortcuts</h2>
            <p className="mt-1 text-xs text-slate-500">
              Choose the shortcuts prioritized in Senior Mode.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {SHORTCUT_OPTIONS.map((opt) => {
                const selected = preference.one_click_actions.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      const next = selected
                        ? preference.one_click_actions.filter((a) => a !== opt.value)
                        : [...preference.one_click_actions, opt.value];
                      void savePatch({ one_click_actions: next }, "Shortcuts saved.");
                    }}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition",
                      selected
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    {selected ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 2: LANGUAGE & TRANSLATE */}
      {tab === "language" ? (
        <div className="space-y-4">
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-2 text-slate-900">
              <Languages className="h-5 w-5 text-claro-blue" aria-hidden />
              <h2 className="text-base font-semibold">Your Language</h2>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">
                Preferred language
                <select
                  value={preference.preferred_language}
                  onChange={(e) =>
                    void savePatch({ preferred_language: e.target.value }, "Language updated.")
                  }
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
                >
                  {languages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-600">
                Fallback language
                <select
                  value={preference.fallback_language}
                  onChange={(e) =>
                    void savePatch({ fallback_language: e.target.value }, "Fallback language updated.")
                  }
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
                >
                  {languages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Real Gemini Medical Translator */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Translate to {languageName}
              </h2>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-claro-blue">
                Keeps units & medicine names exact
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {TRANSLATE_SAMPLES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSampleText(s)}
                  className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-600 hover:bg-blue-50 hover:text-claro-blue"
                >
                  {s.slice(0, 38)}…
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              placeholder="Paste any report finding or medicine instruction to translate..."
              className="mt-3 w-full rounded-2xl border border-slate-200 p-3.5 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />

            <button
              type="button"
              disabled={translating || !sampleText.trim()}
              onClick={() => void handleTranslate()}
              className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
            >
              {translating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {translating ? "Translating..." : `Translate to ${languageName}`}
            </button>

            {localized.length > 0 ? (
              <div className="mt-5 max-h-[340px] space-y-3 overflow-y-auto pr-1">
                {localized.slice(0, 6).map((item) => {
                  const langLabel = languages.find((l) => l.code === item.language)?.name ?? item.language;
                  return (
                    <article
                      key={item.id}
                      className="rounded-2xl border border-slate-100 bg-slate-50 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-claro-blue ring-1 ring-slate-200">
                          {langLabel}
                        </span>
                        <div className="flex items-center gap-2">
                          <ReadAloudButton text={item.localized_text} language={item.language} />
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(item.localized_text);
                              setCopiedId(String(item.id));
                              window.setTimeout(() => setCopiedId(""), 1800);
                            }}
                            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600"
                          >
                            {copiedId === String(item.id) ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedId === String(item.id) ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </div>
                      <p className="mt-2.5 text-sm font-medium leading-6 text-slate-900">
                        {item.localized_text}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Original: {item.original_text}</p>
                    </article>
                  );
                })}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {/* TAB 3: VOICE & READ-ALOUD */}
      {tab === "voice" ? (
        <div className="space-y-4">
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-900">
                <Volume2 className="h-5 w-5 text-claro-blue" aria-hidden />
                <h2 className="text-base font-semibold">Live Read-Aloud Player</h2>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                Voice language: {languageName}
              </span>
            </div>

            {!speechSupported ? (
              <p className="mt-3 rounded-2xl bg-amber-50 p-3 text-xs text-amber-900">
                Your browser doesn&rsquo;t support built-in speech playback. Try Chrome, Edge, or Safari.
              </p>
            ) : null}

            <textarea
              rows={4}
              value={voiceText}
              onChange={(e) => {
                stopSpeech();
                setVoiceText(e.target.value);
              }}
              placeholder="Paste any health explanation to hear it read aloud..."
              className="mt-4 w-full rounded-2xl border border-slate-200 p-3.5 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {speechState === "playing" ? (
                <button
                  type="button"
                  onClick={pauseSpeech}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  <Pause className="h-4 w-4" aria-hidden />
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!speechSupported || !voiceText.trim()}
                  onClick={startSpeech}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Play className="h-4 w-4" aria-hidden />
                  {speechState === "paused" ? "Resume" : "Play"}
                </button>
              )}

              <button
                type="button"
                disabled={speechState === "idle"}
                onClick={stopSpeech}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 disabled:opacity-40"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
                Stop
              </button>

              <select
                value={voiceSpeed}
                onChange={(e) => {
                  stopSpeech();
                  setVoiceSpeed(e.target.value);
                }}
                aria-label="Voice speed"
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700"
              >
                <option value="0.8">0.8× Slower</option>
                <option value="1.0">1.0× Normal</option>
                <option value="1.2">1.2× Faster</option>
              </select>

              <button
                type="button"
                disabled={savingScript || !voiceText.trim()}
                onClick={() => void handleSaveScript()}
                className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {savingScript ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                Save Script
              </button>
            </div>
          </section>

          {voiceHistory.length > 0 ? (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900">Saved Voice Scripts</h3>
              <ul className="mt-3 max-h-[260px] divide-y divide-slate-100 overflow-y-auto pr-1">
                {voiceHistory.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                    <p className="line-clamp-2 flex-1 text-xs leading-5 text-slate-700">
                      {item.script_text}
                    </p>
                    <ReadAloudButton text={item.script_text} language={item.language} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SwitchRow({
  icon,
  title,
  description,
  checked,
  onChange
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 py-4 text-left"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div>
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
        </div>
      </div>
      <span
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
          checked ? "bg-emerald-600" : "bg-slate-300"
        )}
        aria-hidden
      >
        <span
          className={cn(
            "inline-block h-4 w-4 transform rounded-full bg-white shadow transition",
            checked ? "translate-x-6" : "translate-x-1"
          )}
        />
      </span>
    </button>
  );
}
