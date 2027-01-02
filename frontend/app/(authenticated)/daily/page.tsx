"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  Apple,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Droplets,
  Dumbbell,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Smile,
  Sparkles,
  Stethoscope,
  Thermometer,
  Trash2,
  Zap
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ReadAloudButton, formatLocalDate } from "@/components/analysis-helpers";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { apiGet, apiJson } from "@/lib/api";
import { futureApi, type WearableStrategy } from "@/lib/future-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type SymptomStatusItem = {
  date: string;
  state: string;
  label: string;
  note: string;
};

type SymptomLog = {
  id: number;
  symptom: string;
  severity: string;
  pain_level: number | null;
  started_at: string;
  ended_at: string | null;
  is_resolved?: boolean;
  current_state?: string;
  clean_notes?: string;
  status_history?: SymptomStatusItem[];
  age_days?: number;
  needs_followup?: boolean;
  triggers: string[];
  notes: string;
  doctor_consultation_recommended: boolean;
  safety_notes: string[];
};

type JournalEntry = {
  id: number;
  entry_date: string;
  title: string;
  notes: string;
  mood: number | null;
  stress: number | null;
  sleep_hours: string | null;
  energy: number | null;
  pain: number | null;
  water_ml: number | null;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  blood_sugar_mg_dl: number | null;
  tags: string[];
};

type LifestylePlan = {
  id: number;
  plan_type: string;
  title: string;
  summary: string;
  recommendations: string[];
  restrictions: string[];
  doctor_consultation_prompts: string[];
  safety_notes: string[];
  is_outdated?: boolean;
  outdated_reason?: string;
  model_name: string;
  prompt_version: string;
  generated_at?: string;
};

type ProgressDelta = {
  metric: string;
  previous: number | null;
  current: number | null;
  delta: number | null;
  unit: string;
  direction: string;
};

type WeeklyProgress = {
  logged_days_this_week: number;
  improved: ProgressDelta[];
  needs_attention: ProgressDelta[];
  steady: ProgressDelta[];
  missing_signals: string[];
  user_feeling: string | null;
  mismatch_flags: string[];
  mismatch_messages: string[];
};

type DailyTab = "checkin" | "plans" | "history";
type CheckInMode = "symptom" | "journal";

const SYMPTOM_CHIPS = ["Headache", "Fever", "Fatigue", "Cough", "Nausea", "Body pain"];
const TAG_CHIPS = ["work", "medicine", "food", "sleep", "stress", "exercise"];
const SEVERITY_OPTIONS = [
  { value: "mild", label: "Mild", active: "bg-emerald-600 text-white" },
  { value: "moderate", label: "Moderate", active: "bg-amber-600 text-white" },
  { value: "severe", label: "Severe", active: "bg-rose-600 text-white" },
  { value: "critical", label: "Critical", active: "bg-red-700 text-white" }
];

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function DailyHealthPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();

  const [activeTab, setActiveTab] = useState<DailyTab>("checkin");
  const [checkInMode, setCheckInMode] = useState<CheckInMode>("symptom");

  // Symptom state
  const [symptom, setSymptom] = useState("");
  const [severity, setSeverity] = useState("mild");
  const [painLevel, setPainLevel] = useState(0);
  const [symptomNotes, setSymptomNotes] = useState("");
  const [tags, setTags] = useState<string[]>([]);

  // Journal state
  const [journalTitle, setJournalTitle] = useState("");
  const [journalNotes, setJournalNotes] = useState("");
  const [mood, setMood] = useState(7);
  const [stress, setStress] = useState(4);
  const [energy, setEnergy] = useState(7);
  const [sleepHours, setSleepHours] = useState("");
  const [waterMl, setWaterMl] = useState("");
  const [systolicBp, setSystolicBp] = useState("");
  const [diastolicBp, setDiastolicBp] = useState("");
  const [bloodSugar, setBloodSugar] = useState("");
  const [userFeeling, setUserFeeling] = useState("same");

  // History & Plans
  const [search, setSearch] = useState("");
  const [symptomFilter, setSymptomFilter] = useState<"all" | "ongoing" | "resolved">("all");
  const [planTab, setPlanTab] = useState<"diet" | "exercise">("diet");
  const [showOlderPlans, setShowOlderPlans] = useState(false);
  const [expandedPlanIds, setExpandedPlanIds] = useState<number[]>([]);
  const [symptoms, setSymptoms] = useState<SymptomLog[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [plans, setPlans] = useState<LifestylePlan[]>([]);
  const [weeklyProgress, setWeeklyProgress] = useState<WeeklyProgress | null>(null);
  const [wearableAvgs, setWearableAvgs] = useState<WearableStrategy["weekly_averages"] | null>(null);
  const [updatingSymptomId, setUpdatingSymptomId] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [planningType, setPlanningType] = useState<"diet" | "exercise" | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const severeSymptom = severity === "severe" || severity === "critical" || painLevel >= 8;
  const filteredPlans = useMemo(
    () => plans.filter((plan) => plan.plan_type === planTab),
    [planTab, plans]
  );

  const filteredJournal = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return journal;
    return journal.filter((entry) =>
      [entry.title, entry.notes, ...entry.tags].join(" ").toLowerCase().includes(q)
    );
  }, [journal, search]);

  const filteredSymptoms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return symptoms.filter((s) => {
      const matchesFilter =
        symptomFilter === "all" ||
        (symptomFilter === "ongoing" && !s.is_resolved) ||
        (symptomFilter === "resolved" && Boolean(s.is_resolved));
      const matchesQ =
        !q || [s.symptom, s.notes, s.severity, ...s.triggers].join(" ").toLowerCase().includes(q);
      return matchesFilter && matchesQ;
    });
  }, [symptoms, search, symptomFilter]);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  async function loadHistory() {
    setLoading(true);
    setErrorMsg("");
    try {
      const [symptomData, journalData, planData, progressData, wearableData] = await Promise.all([
        apiGet<SymptomLog[]>("/daily-health/symptoms/", token),
        apiGet<JournalEntry[]>("/daily-health/journal/", token),
        apiGet<LifestylePlan[]>("/daily-health/plans/", token),
        apiGet<WeeklyProgress>("/daily-health/weekly-progress/", token).catch(() => null),
        token ? futureApi.wearableStrategy(token).catch(() => null) : Promise.resolve(null)
      ]);
      setSymptoms(symptomData);
      setJournal(journalData);
      setPlans(planData);
      setWeeklyProgress(progressData);
      setWearableAvgs(wearableData?.weekly_averages ?? null);
    } catch {
      setErrorMsg("Could not load your daily health records. Please refresh.");
    } finally {
      setLoading(false);
    }
  }

  async function submitSymptom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!symptom.trim()) {
      setErrorMsg("Choose or type a symptom first.");
      return;
    }
    setSaving(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const saved = await apiJson<SymptomLog>("/daily-health/symptoms/", {
        method: "POST",
        token,
        body: {
          symptom: symptom.trim(),
          severity,
          pain_level: painLevel,
          started_at: new Date().toISOString(),
          triggers: tags,
          notes: symptomNotes.trim()
        }
      });
      setSymptoms((curr) => [saved, ...curr]);
      setSymptom("");
      setSeverity("mild");
      setPainLevel(0);
      setSymptomNotes("");
      setTags([]);
      setSuccessMsg(
        saved.doctor_consultation_recommended
          ? "Symptom saved. Because this is severe, consider checking with a doctor."
          : "Symptom logged to your health history."
      );
    } catch {
      setErrorMsg("Could not save symptom. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function submitJournal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const saved = await apiJson<JournalEntry>("/daily-health/journal/", {
        method: "POST",
        token,
        body: {
          entry_date: new Date().toISOString().slice(0, 10),
          title: journalTitle.trim(),
          notes: journalNotes.trim(),
          mood,
          stress,
          energy,
          sleep_hours: sleepHours ? Number(sleepHours) : null,
          water_ml: waterMl ? Number(waterMl) : null,
          systolic_bp: systolicBp ? Number(systolicBp) : null,
          diastolic_bp: diastolicBp ? Number(diastolicBp) : null,
          blood_sugar_mg_dl: bloodSugar ? Number(bloodSugar) : null,
          tags: Array.from(new Set([...tags.filter((t) => !t.startsWith("feeling:")), `feeling:${userFeeling}`]))
        }
      });
      setJournal((curr) => [saved, ...curr]);
      const refreshedProgress = await apiGet<WeeklyProgress>("/daily-health/weekly-progress/", token).catch(() => null);
      if (refreshedProgress) setWeeklyProgress(refreshedProgress);
      setJournalTitle("");
      setJournalNotes("");
      setSleepHours("");
      setWaterMl("");
      setSystolicBp("");
      setDiastolicBp("");
      setBloodSugar("");
      setTags([]);
      setSuccessMsg(
        userFeeling === "severe"
          ? "Saved. Because you marked feeling severe, consider speaking with a clinician promptly."
          : "Journal entry saved for today."
      );
    } catch {
      setErrorMsg("Could not save journal entry. Check your numbers and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function generatePlan(planType: "diet" | "exercise") {
    setPlanningType(planType);
    setPlanTab(planType);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const created = await apiJson<LifestylePlan>("/daily-health/plans/", {
        method: "POST",
        token,
        body: { plan_type: planType }
      });
      setPlans((curr) => [created, ...curr]);
      setSuccessMsg(`Created a personalized ${planType} plan using your profile and reports.`);
    } catch {
      setErrorMsg("Could not generate plan right now. Please try again.");
    } finally {
      setPlanningType(null);
    }
  }

  async function updateSymptomState(symptomId: number, state: string) {
    setUpdatingSymptomId(symptomId);
    setErrorMsg("");
    try {
      const updated = await apiJson<SymptomLog>(`/daily-health/symptoms/${symptomId}/status-update/`, {
        method: "POST",
        token,
        body: { state }
      });
      setSymptoms((curr) => curr.map((s) => (s.id === updated.id ? updated : s)));
      const refreshedProgress = await apiGet<WeeklyProgress>("/daily-health/weekly-progress/", token).catch(() => null);
      if (refreshedProgress) setWeeklyProgress(refreshedProgress);
      setSuccessMsg(
        state === "resolved"
          ? `Marked "${updated.symptom}" as resolved.`
          : state === "severe"
            ? `Escalated "${updated.symptom}" to severe — review with a clinician.`
            : `Updated "${updated.symptom}" status to ${state}.`
      );
    } catch {
      setErrorMsg("Could not update symptom status. Please try again.");
    } finally {
      setUpdatingSymptomId(null);
    }
  }

  async function deleteSymptom(id: number) {
    try {
      await apiJson<null>(`/daily-health/symptoms/${id}/`, { method: "DELETE", token });
      setSymptoms((curr) => curr.filter((s) => s.id !== id));
      const refreshedProgress = await apiGet<WeeklyProgress>("/daily-health/weekly-progress/", token).catch(() => null);
      if (refreshedProgress) setWeeklyProgress(refreshedProgress);
      setSuccessMsg("Symptom removed.");
    } catch {
      setErrorMsg("Could not delete symptom entry.");
    }
  }

  async function deleteJournal(id: number) {
    try {
      await apiJson<null>(`/daily-health/journal/${id}/`, { method: "DELETE", token });
      setJournal((curr) => curr.filter((j) => j.id !== id));
      const refreshedProgress = await apiGet<WeeklyProgress>("/daily-health/weekly-progress/", token).catch(() => null);
      if (refreshedProgress) setWeeklyProgress(refreshedProgress);
      setSuccessMsg("Journal entry removed.");
    } catch {
      setErrorMsg("Could not delete journal entry.");
    }
  }

  function toggleTag(tag: string) {
    setTags((curr) => (curr.includes(tag) ? curr.filter((t) => t !== tag) : [...curr, tag]));
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading daily health" />
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="p-6">
        <UnauthorizedState
          action={
            <button
              className="min-h-11 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white"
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

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* Warm Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Daily Health</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            How are you feeling today?
          </h1>
          <p className="mt-1.5 max-w-xl text-base text-slate-600">
            Log symptoms or a quick daily note, and generate personalized diet &amp; exercise plans grounded in your records.
          </p>
        </div>

        <div className="flex shrink-0 gap-2 text-xs font-semibold text-slate-600">
          <span className="rounded-full bg-white px-3 py-1.5 shadow-sm ring-1 ring-slate-200">
            {symptoms.length} symptoms
          </span>
          <span className="rounded-full bg-white px-3 py-1.5 shadow-sm ring-1 ring-slate-200">
            {journal.length} notes
          </span>
        </div>
      </div>

      {/* Feedback messages */}
      {errorMsg ? (
        <div className="mt-5 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
          {errorMsg}
        </div>
      ) : null}
      {successMsg ? (
        <div className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
          {successMsg}
        </div>
      ) : null}

      {/* Weekly Progress Summary (What Improved vs. Dropped) */}
      {weeklyProgress && weeklyProgress.logged_days_this_week > 0 ? (
        <WeeklyProgressCard progress={weeklyProgress} />
      ) : null}

      {/* Mental Wellness & Wearable Summary Strip */}
      {journal.length > 0 || wearableAvgs?.avg_steps != null ? (() => {
        const recentMoods = journal.slice(0, 7).map((j) => j.mood).filter((v): v is number => v !== null);
        const recentStress = journal.slice(0, 7).map((j) => j.stress).filter((v): v is number => v !== null);
        const avgMood = recentMoods.length ? (recentMoods.reduce((a, b) => a + b, 0) / recentMoods.length).toFixed(1) : null;
        const avgStress = recentStress.length ? (recentStress.reduce((a, b) => a + b, 0) / recentStress.length).toFixed(1) : null;
        const needsGentleSupport = (avgMood !== null && Number(avgMood) <= 3.5) || (avgStress !== null && Number(avgStress) >= 8);
        return (
          <section className="mt-5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smile className="h-4 w-4 text-claro-mint" aria-hidden />
                <h2 className="text-sm font-semibold text-claro-ink">Mental Wellness &amp; Activity Snapshot</h2>
              </div>
              <button
                type="button"
                onClick={() => router.push("/care?tab=integrations")}
                className="text-xs font-semibold text-claro-blue hover:underline"
              >
                Log / import wearable data ›
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[11px] text-slate-500">Avg mood</p>
                <p className="text-sm font-semibold text-claro-ink">{avgMood ? `${avgMood}/10` : "—"}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[11px] text-slate-500">Avg stress</p>
                <p className="text-sm font-semibold text-claro-ink">{avgStress ? `${avgStress}/10` : "—"}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[11px] text-slate-500">Avg steps (7d)</p>
                <p className="text-sm font-semibold text-claro-ink">
                  {wearableAvgs?.avg_steps != null ? wearableAvgs.avg_steps.toLocaleString() : "—"}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[11px] text-slate-500">Avg sleep (7d)</p>
                <p className="text-sm font-semibold text-claro-ink">
                  {wearableAvgs?.avg_sleep_hours != null ? `${wearableAvgs.avg_sleep_hours}h` : "—"}
                </p>
              </div>
            </div>
            {needsGentleSupport ? (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Your recent mood/stress logs suggest it&rsquo;s been a heavy week. Consider reaching out to a trusted person or healthcare professional — and seek immediate local support if you ever feel unsafe.
              </p>
            ) : null}
          </section>
        );
      })() : null}

      {/* Airy 3-Tab Navigation */}
      <nav className="mt-6 flex gap-6 overflow-x-auto border-b border-slate-200 px-1" aria-label="Daily health sections">
        {(
          [
            { key: "checkin", label: "Check-In" },
            { key: "plans", label: `AI Plans (${plans.length})` },
            { key: "history", label: `History (${symptoms.length + journal.length})` }
          ] as Array<{ key: DailyTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setActiveTab(tab.key);
              setSuccessMsg("");
              setErrorMsg("");
            }}
            className={cn(
              "shrink-0 border-b-2 pb-3 text-sm font-semibold transition",
              activeTab === tab.key
                ? "border-claro-blue text-claro-blue"
                : "border-transparent text-slate-500 hover:text-claro-ink"
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* ---------- TAB 1: CHECK-IN ---------- */}
      {activeTab === "checkin" ? (
        <div className="mt-6 space-y-5">
          {/* Clean Segmented Toggle: Symptom vs Journal */}
          <div className="inline-flex rounded-full bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setCheckInMode("symptom")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition",
                checkInMode === "symptom" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
              )}
            >
              <Thermometer className="h-4 w-4" aria-hidden />
              Log a symptom
            </button>
            <button
              type="button"
              onClick={() => setCheckInMode("journal")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition",
                checkInMode === "journal" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
              )}
            >
              <BookOpen className="h-4 w-4" aria-hidden />
              Daily journal
            </button>
          </div>

          {checkInMode === "symptom" ? (
            <form className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7" onSubmit={submitSymptom}>
              {severeSymptom ? (
                <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-claro-critical" aria-hidden />
                  <span>
                    <strong>Severe symptom alert:</strong> Breathing trouble, chest pain, fainting, or high pain (8–10) should be reviewed by a clinician or urgent care right away.
                  </span>
                </div>
              ) : null}

              <div className="space-y-5">
                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Quick pick</p>
                  <div className="flex flex-wrap gap-2">
                    {SYMPTOM_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setSymptom(chip)}
                        className={cn(
                          "rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                          symptom === chip
                            ? "bg-claro-blue text-white shadow-sm"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        )}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-xs font-semibold text-slate-600">
                  Symptom
                  <input
                    className={`${inputClass} mt-1.5`}
                    placeholder="Or type any symptom..."
                    value={symptom}
                    onChange={(e) => setSymptom(e.target.value)}
                  />
                </label>

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">How strong is it?</p>
                  <div className="flex flex-wrap gap-2">
                    {SEVERITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSeverity(opt.value)}
                        className={cn(
                          "rounded-full px-4 py-1.5 text-xs font-semibold transition",
                          severity === opt.value
                            ? opt.active
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <RangeSlider icon={Thermometer} label="Pain level" min={0} max={10} value={painLevel} onChange={setPainLevel} />

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Possible triggers (optional)</p>
                  <div className="flex flex-wrap gap-2">
                    {TAG_CHIPS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-semibold capitalize transition",
                          tags.includes(tag)
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block text-xs font-semibold text-slate-600">
                  Notes (optional)
                  <textarea
                    className={`${inputClass} mt-1.5`}
                    rows={2}
                    placeholder="When did it start? Anything that helped or worsened it?"
                    value={symptomNotes}
                    onChange={(e) => setSymptomNotes(e.target.value)}
                  />
                </label>

                <button
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                  {saving ? "Saving..." : "Save symptom"}
                </button>
              </div>
            </form>
          ) : (
            <form className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7" onSubmit={submitJournal}>
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-600">
                    Headline (optional)
                    <input
                      className={`${inputClass} mt-1.5`}
                      placeholder="e.g. Good energy after morning walk"
                      value={journalTitle}
                      onChange={(e) => setJournalTitle(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Sleep last night (hours)
                    <input
                      className={`${inputClass} mt-1.5`}
                      inputMode="decimal"
                      placeholder="e.g. 7.5"
                      value={sleepHours}
                      onChange={(e) => setSleepHours(e.target.value)}
                    />
                  </label>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <RangeSlider icon={Smile} label="Mood" min={1} max={10} value={mood} onChange={setMood} />
                  <RangeSlider icon={AlertCircle} label="Stress" min={1} max={10} value={stress} onChange={setStress} />
                  <RangeSlider icon={Zap} label="Energy" min={1} max={10} value={energy} onChange={setEnergy} />
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">How does your week feel overall?</p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: "better", label: "Better", cls: "bg-emerald-600 text-white" },
                      { value: "same", label: "Same", cls: "bg-claro-ink text-white" },
                      { value: "worse", label: "Worse", cls: "bg-amber-600 text-white" },
                      { value: "severe", label: "Severe", cls: "bg-red-700 text-white" }
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setUserFeeling(opt.value)}
                        className={cn(
                          "rounded-full px-4 py-1.5 text-xs font-semibold transition",
                          userFeeling === opt.value
                            ? opt.cls
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {userFeeling === "severe" ? (
                    <p className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                      If you are experiencing severe symptoms right now, please contact a doctor or urgent care promptly.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-4">
                  <label className="block text-xs font-semibold text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Droplets className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Water (ml)
                    </span>
                    <input
                      className={`${inputClass} mt-1.5 py-2`}
                      inputMode="numeric"
                      placeholder="2000"
                      value={waterMl}
                      onChange={(e) => setWaterMl(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    BP top (Sys)
                    <input
                      className={`${inputClass} mt-1.5 py-2`}
                      inputMode="numeric"
                      placeholder="128"
                      value={systolicBp}
                      onChange={(e) => setSystolicBp(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    BP bottom (Dia)
                    <input
                      className={`${inputClass} mt-1.5 py-2`}
                      inputMode="numeric"
                      placeholder="82"
                      value={diastolicBp}
                      onChange={(e) => setDiastolicBp(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Sugar (mg/dL)
                    <input
                      className={`${inputClass} mt-1.5 py-2`}
                      inputMode="numeric"
                      placeholder="104"
                      value={bloodSugar}
                      onChange={(e) => setBloodSugar(e.target.value)}
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-600">
                  Notes (optional)
                  <textarea
                    className={`${inputClass} mt-1.5`}
                    rows={2}
                    placeholder="How did meals, sleep, or exercise go today?"
                    value={journalNotes}
                    onChange={(e) => setJournalNotes(e.target.value)}
                  />
                </label>

                <button
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
                  {saving ? "Saving..." : "Save journal entry"}
                </button>
              </div>
            </form>
          )}
        </div>
      ) : null}

      {/* ---------- TAB 2: PERSONALIZED AI PLANS ---------- */}
      {activeTab === "plans" ? (
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <div className="inline-flex rounded-full bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setPlanTab("diet")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition",
                  planTab === "diet" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
                )}
              >
                <Apple className="h-3.5 w-3.5 text-claro-mint" aria-hidden />
                Diet
              </button>
              <button
                type="button"
                onClick={() => setPlanTab("exercise")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition",
                  planTab === "exercise" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
                )}
              >
                <Dumbbell className="h-3.5 w-3.5 text-claro-blue" aria-hidden />
                Exercise
              </button>
            </div>

            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
              type="button"
              disabled={planningType !== null}
              onClick={() => generatePlan(planTab)}
            >
              {planningType === planTab ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
              )}
              {planningType === planTab
                ? "Personalizing..."
                : `Generate ${planTab} plan`}
            </button>
          </div>

          {filteredPlans.length === 0 ? (
            <div className="rounded-3xl border-2 border-dashed border-slate-200 bg-white px-6 py-14 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                {planTab === "diet" ? <Apple className="h-6 w-6" aria-hidden /> : <Dumbbell className="h-6 w-6" aria-hidden />}
              </span>
              <h2 className="mt-4 text-lg font-semibold text-claro-ink">
                No {planTab} plan yet
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
                Click Generate above to create a personalized {planTab} guide tailored to your allergies, food preference, conditions, and latest lab results.
              </p>
            </div>
          ) : (
            (() => {
              const latestPlan = filteredPlans[0];
              const olderPlans = filteredPlans.slice(1);
              return (
                <div className="space-y-4">
                  <article
                    key={latestPlan.id}
                    className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Latest {planTab} plan
                      </span>
                      {latestPlan.generated_at ? (
                        <span className="text-xs text-slate-500">
                          Created {formatLocalDate(latestPlan.generated_at)}
                        </span>
                      ) : null}
                    </div>
                    {latestPlan.is_outdated ? (
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                        <span>
                          <strong>Outdated plan:</strong> {latestPlan.outdated_reason || "Newer health records are available."}
                        </span>
                        <button
                          className="font-semibold underline"
                          type="button"
                          disabled={planningType !== null}
                          onClick={() => generatePlan(latestPlan.plan_type as "diet" | "exercise")}
                        >
                          Refresh plan
                        </button>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-semibold text-claro-ink">{latestPlan.title}</h2>
                        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600">{latestPlan.summary}</p>
                      </div>
                      <ReadAloudButton
                        text={`${latestPlan.title}. ${latestPlan.summary} Recommendations: ${latestPlan.recommendations.join(". ")}`}
                        label="Listen"
                      />
                    </div>

                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      <PlanList
                        icon={<CheckCircle2 className="h-4 w-4 text-claro-mint" aria-hidden />}
                        title="Recommended"
                        items={latestPlan.recommendations}
                        bg="bg-emerald-50/50"
                      />
                      <PlanList
                        icon={<AlertCircle className="h-4 w-4 text-amber-700" aria-hidden />}
                        title="Avoid / Be careful with"
                        items={latestPlan.restrictions}
                        bg="bg-amber-50/50"
                      />
                      <PlanList
                        icon={<Stethoscope className="h-4 w-4 text-claro-blue" aria-hidden />}
                        title="Ask your doctor"
                        items={latestPlan.doctor_consultation_prompts}
                        bg="bg-blue-50/50"
                      />
                      <PlanList
                        icon={<ShieldAlert className="h-4 w-4 text-slate-500" aria-hidden />}
                        title="Safety notes"
                        items={latestPlan.safety_notes}
                        bg="bg-slate-50"
                      />
                    </div>
                  </article>

                  {olderPlans.length > 0 ? (
                    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                      <button
                        type="button"
                        onClick={() => setShowOlderPlans((v) => !v)}
                        className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50"
                      >
                        <span className="text-sm font-semibold text-claro-ink">
                          Previous {planTab} plans ({olderPlans.length})
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                          {showOlderPlans ? "Hide" : "Show history"}
                          {showOlderPlans ? (
                            <ChevronUp className="h-4 w-4" aria-hidden />
                          ) : (
                            <ChevronDown className="h-4 w-4" aria-hidden />
                          )}
                        </span>
                      </button>

                      {showOlderPlans ? (
                        <div className="divide-y divide-slate-100 border-t border-slate-100">
                          {olderPlans.map((plan) => {
                            const expanded = expandedPlanIds.includes(plan.id);
                            return (
                              <div key={plan.id} className="p-4 sm:px-5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPlanIds((prev) =>
                                      prev.includes(plan.id)
                                        ? prev.filter((id) => id !== plan.id)
                                        : [...prev, plan.id]
                                    )
                                  }
                                  className="flex w-full items-start justify-between gap-3 text-left"
                                >
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className="text-sm font-semibold text-claro-ink">{plan.title}</h3>
                                      {plan.is_outdated ? (
                                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                          Outdated
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                                      {plan.generated_at ? `${formatLocalDate(plan.generated_at)} · ` : ""}
                                      {plan.summary}
                                    </p>
                                  </div>
                                  <span className="mt-0.5 shrink-0 text-xs font-semibold text-claro-blue">
                                    {expanded ? "Collapse" : "View"}
                                  </span>
                                </button>

                                {expanded ? (
                                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                                    <div className="flex justify-end">
                                      <ReadAloudButton
                                        text={`${plan.title}. ${plan.summary} Recommendations: ${plan.recommendations.join(". ")}`}
                                        label="Listen"
                                      />
                                    </div>
                                    <div className="grid gap-3 md:grid-cols-2">
                                      <PlanList
                                        icon={<CheckCircle2 className="h-4 w-4 text-claro-mint" aria-hidden />}
                                        title="Recommended"
                                        items={plan.recommendations}
                                        bg="bg-emerald-50/50"
                                      />
                                      <PlanList
                                        icon={<AlertCircle className="h-4 w-4 text-amber-700" aria-hidden />}
                                        title="Avoid / Be careful with"
                                        items={plan.restrictions}
                                        bg="bg-amber-50/50"
                                      />
                                      <PlanList
                                        icon={<Stethoscope className="h-4 w-4 text-claro-blue" aria-hidden />}
                                        title="Ask your doctor"
                                        items={plan.doctor_consultation_prompts}
                                        bg="bg-blue-50/50"
                                      />
                                      <PlanList
                                        icon={<ShieldAlert className="h-4 w-4 text-slate-500" aria-hidden />}
                                        title="Safety notes"
                                        items={plan.safety_notes}
                                        bg="bg-slate-50"
                                      />
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                </div>
              );
            })()
          )}
        </div>
      ) : null}

      {/* ---------- TAB 3: HISTORY ---------- */}
      {activeTab === "history" ? (
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative block w-full max-w-sm">
              <span className="sr-only">Search history</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                placeholder="Search symptoms or journal notes..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="inline-flex rounded-full bg-slate-100 p-1">
              {(["all", "ongoing", "resolved"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSymptomFilter(opt)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold capitalize transition",
                    symptomFilter === opt ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
                  )}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2">
                <Thermometer className="h-4 w-4 text-claro-rose" aria-hidden />
                <h2 className="text-base font-semibold text-claro-ink">Symptoms ({filteredSymptoms.length})</h2>
              </div>
              <div className="mt-4 space-y-3">
                {filteredSymptoms.length ? (
                  filteredSymptoms.map((item) => {
                    const activeState = item.current_state || (item.is_resolved ? "resolved" : "ongoing");
                    const cleanNotes = item.clean_notes ?? item.notes;
                    const history = item.status_history ?? [];
                    return (
                      <article key={item.id} className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-claro-ink">
                                {item.symptom}
                              </p>
                              <span className="text-xs font-medium capitalize text-slate-500">
                                {item.severity}
                              </span>
                              {activeState === "improving" ? (
                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-claro-blue">
                                  Improving
                                </span>
                              ) : activeState === "worsening" ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Getting worse
                                </span>
                              ) : activeState === "resolved" ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  Resolved
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {formatLocalDate(item.started_at)}
                              {item.pain_level !== null ? ` · Pain ${item.pain_level}/10` : ""}
                              {item.needs_followup ? " · Still ongoing?" : ""}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {item.doctor_consultation_recommended && !item.is_resolved ? (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800">
                                Review with doctor
                              </span>
                            ) : null}
                            <button
                              type="button"
                              aria-label={`Delete ${item.symptom}`}
                              title="Delete entry"
                              onClick={() => deleteSymptom(item.id)}
                              className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-claro-rose"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </div>
                        </div>

                        {cleanNotes ? (
                          <p className="mt-2 text-sm leading-6 text-slate-700">{cleanNotes}</p>
                        ) : null}

                        {history.length > 0 ? (
                          <details className="mt-2 text-[11px] text-slate-500">
                            <summary className="cursor-pointer font-medium hover:text-slate-700">
                              Status updates ({history.length})
                            </summary>
                            <ul className="mt-1.5 space-y-1 border-l-2 border-slate-200 pl-3">
                              {history.map((h, i) => (
                                <li key={i}>
                                  <span className="font-semibold text-slate-600">{h.date}:</span> {h.label}
                                  {h.note ? ` — ${h.note}` : ""}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}

                        {!item.is_resolved ? (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {(
                              [
                                { key: "improving", label: "Improving", activeCls: "border-claro-blue bg-claro-blue text-white", idleCls: "border-slate-200 bg-white text-slate-600 hover:bg-blue-50" },
                                { key: "worsening", label: "Worse", activeCls: "border-amber-600 bg-amber-600 text-white", idleCls: "border-slate-200 bg-white text-slate-600 hover:bg-amber-50" },
                                { key: "severe", label: "Severe", activeCls: "border-rose-600 bg-rose-600 text-white", idleCls: "border-rose-200 bg-white text-rose-700 hover:bg-rose-50" },
                                { key: "resolved", label: "Resolved", activeCls: "border-emerald-600 bg-emerald-600 text-white", idleCls: "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50" }
                              ] as const
                            ).map((btn) => {
                              const isCurrent = activeState === btn.key;
                              return (
                                <button
                                  key={btn.key}
                                  type="button"
                                  disabled={updatingSymptomId === item.id || isCurrent}
                                  onClick={() => updateSymptomState(item.id, btn.key)}
                                  className={cn(
                                    "rounded-full border px-3 py-1 text-[11px] font-semibold transition disabled:cursor-default",
                                    isCurrent ? btn.activeCls : btn.idleCls
                                  )}
                                >
                                  {isCurrent ? `✓ ${btn.label}` : btn.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="mt-3">
                            <button
                              type="button"
                              disabled={updatingSymptomId === item.id}
                              onClick={() => updateSymptomState(item.id, "ongoing")}
                              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden />
                              Reopen
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })
                ) : (
                  <EmptyState title="No symptoms logged" message="Use Check-In to record how you feel." />
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-claro-blue" aria-hidden />
                <h2 className="text-base font-semibold text-claro-ink">Journal ({filteredJournal.length})</h2>
              </div>
              <div className="mt-4 space-y-3">
                {filteredJournal.length ? (
                  filteredJournal.map((entry) => (
                    <article key={entry.id} className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-claro-ink">{entry.title || formatLocalDate(entry.entry_date)}</p>
                        <button
                          type="button"
                          aria-label={`Delete ${entry.title || "journal entry"}`}
                          title="Delete entry"
                          onClick={() => deleteJournal(entry.id)}
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-claro-rose"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatLocalDate(entry.entry_date)}
                        {entry.mood !== null ? ` · Mood ${entry.mood}/10` : ""}
                        {entry.sleep_hours ? ` · Sleep ${formatHours(entry.sleep_hours)}` : ""}
                        {entry.water_ml ? ` · ${entry.water_ml}ml` : ""}
                      </p>
                      {entry.systolic_bp && entry.diastolic_bp ? (
                        <p className="mt-1 text-xs font-medium text-slate-600">
                          BP {entry.systolic_bp}/{entry.diastolic_bp}
                          {entry.blood_sugar_mg_dl ? ` · Sugar ${entry.blood_sugar_mg_dl} mg/dL` : ""}
                        </p>
                      ) : entry.blood_sugar_mg_dl ? (
                        <p className="mt-1 text-xs font-medium text-slate-600">
                          Sugar {entry.blood_sugar_mg_dl} mg/dL
                        </p>
                      ) : null}
                      {entry.notes ? <p className="mt-1.5 text-sm leading-6 text-slate-700">{entry.notes}</p> : null}
                    </article>
                  ))
                ) : (
                  <EmptyState title="No journal entries yet" message="Record a quick daily note in Check-In." />
                )}
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatHours(value: string) {
  const n = Number(value);
  if (!Number.isFinite(n)) return `${value}h`;
  return `${Number(n.toFixed(1))}h`;
}

function WeeklyProgressCard({ progress }: { progress: WeeklyProgress }) {
  const hasComparisons = progress.improved.length > 0 || progress.needs_attention.length > 0;
  return (
    <section className="mt-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-claro-blue" aria-hidden />
          <h2 className="text-sm font-semibold text-claro-ink">Last 7 days progress</h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          Logged {progress.logged_days_this_week} of 7 days
        </span>
      </div>

      {hasComparisons ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {progress.improved.map((item) => {
            const wentUp = (item.delta ?? 0) > 0;
            return (
              <span
                key={item.metric}
                className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
              >
                {wentUp ? "▲" : "▼"} {item.metric}: {item.previous} → {item.current} {item.unit}
              </span>
            );
          })}
          {progress.needs_attention.map((item) => {
            const wentUp = (item.delta ?? 0) > 0;
            return (
              <span
                key={item.metric}
                className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800"
              >
                {wentUp ? "▲" : "▼"} {item.metric}: {item.previous} → {item.current} {item.unit}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-500">
          Keep checking in across a second week to unlock automatic Improved vs. Needs Watch comparisons.
        </p>
      )}

      {progress.mismatch_messages.length > 0 ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-900">
          {progress.mismatch_messages.join(" ")}
        </div>
      ) : null}
    </section>
  );
}

function RangeSlider({
  icon: Icon,
  label,
  min,
  max,
  value,
  onChange
}: {
  icon: LucideIcon;
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block rounded-2xl bg-slate-50 p-3.5 text-xs font-semibold text-slate-700">
      <span className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-claro-blue" aria-hidden />
          {label}
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-claro-ink shadow-sm">
          {value}/{max}
        </span>
      </span>
      <input
        className="mt-2.5 w-full accent-claro-blue"
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function PlanList({
  icon,
  title,
  items,
  bg
}: {
  icon: React.ReactNode;
  title: string;
  items: string[];
  bg: string;
}) {
  return (
    <section className={cn("rounded-2xl p-4", bg)}>
      <div className="flex items-center gap-2">
        {icon}
        <h3 className="text-sm font-semibold text-claro-ink">{title}</h3>
      </div>
      {items.length ? (
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-slate-500">None listed.</p>
      )}
    </section>
  );
}
