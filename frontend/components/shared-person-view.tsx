"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Droplets,
  FileHeart,
  HeartPulse,
  Loader2,
  Lock,
  LogOut,
  Phone,
  Pill,
  Printer,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  TrendingUp,
  UserCheck,
  Utensils
} from "lucide-react";
import {
  CopyQuestionsButton,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { LoadingState } from "@/components/app-states";
import { apiGet, apiJson } from "@/lib/api";
import { cn } from "@/lib/ui";

export type SharedPermissionKey =
  | "profile"
  | "reports"
  | "trends"
  | "medications"
  | "symptoms"
  | "journal"
  | "doctor_summary"
  | "emergency_profile";

export type EmergencyProfile = {
  patient_name?: string;
  age?: number | null;
  gender?: string;
  blood_group?: string;
  allergies?: Array<{ name: string; reaction?: string; severity?: string }>;
  current_medicines?: Array<{ brand_name: string; active_ingredient?: string; strength?: string }>;
  known_diseases?: Array<{ name: string; status?: string }>;
  emergency_contacts?: Array<{
    name: string;
    relation?: string;
    phone?: string;
    email?: string;
    is_primary?: boolean;
  }>;
};

type BiomarkerItem = {
  name: string;
  value: string;
  unit: string;
  normal_range: string;
  status: string;
  severity: number;
  summary: string;
  report_title?: string;
  source_date?: string | null;
};

export type SharedOverview = {
  membership_id: number;
  circle_name: string;
  owner_name: string;
  role: string;
  allowed_permissions: SharedPermissionKey[];
  viewed_at: string;
  top_abnormal_biomarkers?: BiomarkerItem[];
  care_brief?: {
    status: "attention" | "steady" | "limited";
    headline: string;
    summary: string;
    highlights: string[];
  };
  profile: {
    identity: {
      username: string;
      email: string;
      age: number | null;
      gender: string;
      blood_group: string;
      location: string;
    };
    known_conditions: Array<{ name: string; status?: string; diagnosed_year?: number | null }>;
    allergies: Array<{ name: string; reaction?: string; severity?: string }>;
    emergency_contacts: Array<{
      name: string;
      relation?: string;
      phone?: string;
      email?: string;
      is_primary?: boolean;
    }>;
  } | null;
  reports: {
    active: Array<{
      id: number;
      document_title: string;
      source_date: string | null;
      health_score: number | null;
      health_status: string;
      overall_summary: string;
      key_findings: string[];
      food_guidance?: string[];
      lifestyle_guidance?: string[];
      doctor_prompts?: string[];
      disclaimer?: string;
      biomarkers?: BiomarkerItem[];
      user_status: string;
    }>;
    archived: Array<{
      id: number;
      document_title: string;
      source_date: string | null;
      health_score: number | null;
      health_status: string;
      overall_summary?: string;
      biomarkers?: BiomarkerItem[];
      user_status: string;
    }>;
  } | null;
  trends: Array<{
    biomarker: string;
    label: string;
    first_value?: number | null;
    latest_value: string | number;
    delta?: number | null;
    unit: string;
    risk_awareness: string[];
    doctor_prompts?: string[];
  }> | null;
  medications: {
    active: Array<{
      id: number;
      brand_name: string;
      active_ingredient: string;
      strength: string;
      purpose: string;
      dosage: string;
      frequency: string;
      timing: string;
      usage_guidance?: string;
      side_effects?: string[];
      food_warnings?: string[];
      alcohol_warning?: string;
      driving_warning?: string;
      pregnancy_breastfeeding_note?: string;
      is_expired: boolean;
      user_status: string;
    }>;
    past: Array<{
      id: number;
      brand_name: string;
      strength: string;
      user_status: string;
      user_reason: string;
      is_expired: boolean;
    }>;
    mismatch_flags: string[];
    warnings: Array<{
      title: string;
      severity: string;
      warning_type?: string;
      medicine: string | null;
      message: string;
      action_prompt?: string;
      is_expired_rx: boolean;
    }>;
  } | null;
  symptoms: Array<{
    id: number;
    symptom: string;
    severity: string;
    pain_level: number | null;
    started_at: string;
    ended_at: string | null;
    doctor_consultation_recommended: boolean;
    notes: string;
  }> | null;
  journal: Array<{
    entry_date: string;
    title: string;
    mood: number | null;
    stress: number | null;
    sleep_hours: string | null;
    water_ml: number | null;
    systolic_bp: number | null;
    diastolic_bp: number | null;
    blood_sugar_mg_dl: number | null;
    notes: string;
  }> | null;
  weekly_progress: {
    improved: Array<{ metric: string; previous: number | null; current: number; delta: number | null; unit: string }>;
    needs_attention: Array<{ metric: string; previous: number | null; current: number; delta: number | null; unit: string }>;
    mismatch_messages: string[];
  } | null;
  lifestyle_plans?: Array<{
    id: number;
    plan_type: string;
    title: string;
    summary: string;
    recommendations: string[];
    restrictions: string[];
    doctor_consultation_prompts: string[];
    generated_at: string;
  }> | null;
  doctor_summary: {
    id: number;
    title: string;
    generated_at: string;
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
      active_medication_review: string;
      daily_progress_note: string;
    };
    questions_for_doctor: string[];
  } | null;
  emergency_profile: EmergencyProfile | null;
};

type SubTab = "overview" | "ai" | "analysis" | "doctor";
type AnalysisSection = "reports" | "medicines" | "trends" | "daily";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  safety_flags?: string[];
};

const ALL_PERM_LABELS: Record<SharedPermissionKey, string> = {
  profile: "Profile & allergies",
  reports: "Lab reports",
  trends: "Health trends",
  medications: "Medicines",
  symptoms: "Symptoms",
  journal: "Daily journal",
  doctor_summary: "Doctor summary",
  emergency_profile: "Emergency card"
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function statusPill(status: string) {
  const s = (status || "").toLowerCase();
  if (s === "normal" || s === "good" || s === "stable" || s === "improving" || s === "active") {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200/80";
  }
  if (s === "low" || s === "needs_attention" || s === "moderate" || s === "fluctuating") {
    return "bg-amber-50 text-amber-800 ring-amber-200/80";
  }
  if (s === "high" || s === "critical" || s === "worsening" || s === "severe") {
    return "bg-rose-50 text-rose-700 ring-rose-200/80";
  }
  return "bg-slate-100 text-slate-600 ring-slate-200/80";
}

function humanizeFlag(flag: string) {
  if (flag.startsWith("taking_expired_rx:")) {
    return `Taking expired prescription: ${flag.split(":")[1]}`;
  }
  if (flag.startsWith("stopped_for_side_effect:")) {
    return `Stopped previously for side effects: ${flag.split(":")[1]}`;
  }
  if (flag === "feels_worse_despite_stable_metrics") {
    return "Feels worse despite steady logged numbers";
  }
  if (flag === "feels_better_despite_worsening_metrics") {
    return "Feels better while some metrics slipped";
  }
  return flag.replaceAll("_", " ");
}

function renderBoldInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold text-slate-900">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

function AiMessageBody({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-sm leading-6 text-slate-700">
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith("- ") || line.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-claro-blue" />
              <span>{renderBoldInline(line.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderBoldInline(line)}</p>;
      })}
    </div>
  );
}

export function SharedPersonView({
  membershipId,
  token,
  isMutual,
  initialSubTab = "overview",
  switchOptions = [],
  onSwitchPerson,
  onBack,
  onShareBack,
  onLeave
}: {
  membershipId: number;
  token: string;
  isMutual: boolean;
  initialSubTab?: SubTab;
  switchOptions?: Array<{ membershipId: number; name: string }>;
  onSwitchPerson?: (membershipId: number) => void;
  onBack: () => void;
  onShareBack?: () => void;
  onLeave: (overview: SharedOverview) => void;
}) {
  const [overview, setOverview] = useState<SharedOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab);
  const [analysisSection, setAnalysisSection] = useState<AnalysisSection>("reports");
  const [expandedReportId, setExpandedReportId] = useState<number | null>(null);

  // Care Circle AI state (per-person, zero migrations)
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState("");
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, membershipId]);

  useEffect(() => {
    setMessages([]);
    setQuestion("");
  }, [membershipId]);

  async function loadOverview() {
    setLoading(true);
    setError("");
    try {
      const data = await apiGet<SharedOverview>(
        `/family-care/shared-with-me/${membershipId}/overview/`,
        token
      );
      setOverview(data);
      if (data.reports?.active?.[0]) {
        setExpandedReportId(data.reports.active[0].id);
      }
      // Choose sensible default full-analysis section
      if (data.reports) setAnalysisSection("reports");
      else if (data.medications) setAnalysisSection("medicines");
      else if (data.trends) setAnalysisSection("trends");
      else setAnalysisSection("daily");
    } catch {
      setError("Could not load this loved one's shared health space right now.");
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [membershipId, token]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    setQuestion("");
    setError("");
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setAsking(true);
    try {
      const res = await apiJson<{ answer: string; safety_flags?: string[] }>(
        `/family-care/shared-with-me/${membershipId}/ask/`,
        {
          method: "POST",
          token,
          body: {
            question: trimmed,
            history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content }))
          }
        }
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          safety_flags: res.safety_flags
        }
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: "Sorry, I couldn't answer that right now. Please try again in a moment."
        }
      ]);
    } finally {
      setAsking(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(question);
  }

  if (loading) {
    return <LoadingState title="Opening shared health space..." />;
  }

  if (error && !overview) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to My Circle
        </button>
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error}
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const allowedSet = new Set(overview.allowed_permissions);
  const hiddenPerms = (Object.keys(ALL_PERM_LABELS) as SharedPermissionKey[]).filter(
    (k) => !allowedSet.has(k)
  );
  const allergies = overview.profile?.allergies ?? overview.emergency_profile?.allergies ?? [];
  const criticalWarnings = (overview.medications?.warnings ?? []).filter(
    (w) => w.severity === "critical" || w.severity === "high"
  );
  const activeReports = overview.reports?.active ?? [];
  const latestReport = activeReports[0] ?? null;
  const activeMeds = overview.medications?.active ?? [];
  const pastMeds = overview.medications?.past ?? [];
  const topAbnormal = overview.top_abnormal_biomarkers ?? [];

  const smartPrompts = [
    "Summarize their health in 3 simple lines",
    "What needs attention right now?",
    ...(allowedSet.has("medications") ? ["Any medicine or allergy risks?"] : []),
    ...(allowedSet.has("symptoms") || allowedSet.has("journal") ? ["How did they do this week?"] : []),
    "Top questions to ask their doctor?"
  ].slice(0, 5);

  const briefSpeakText = overview.care_brief
    ? [overview.care_brief.headline, overview.care_brief.summary, ...overview.care_brief.highlights]
        .filter(Boolean)
        .join(". ")
    : "";

  const emergencyData = overview.emergency_profile ?? (overview.profile
    ? {
        patient_name: overview.owner_name,
        age: overview.profile.identity.age,
        gender: overview.profile.identity.gender,
        blood_group: overview.profile.identity.blood_group,
        allergies: overview.profile.allergies,
        known_diseases: overview.profile.known_conditions.map((c) => ({ name: c.name, status: c.status })),
        current_medicines: activeMeds.map((m) => ({
          brand_name: m.brand_name,
          active_ingredient: m.active_ingredient,
          strength: m.strength
        })),
        emergency_contacts: overview.profile.emergency_contacts
      }
    : null);

  return (
    <div className="space-y-5">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            My Circle
          </button>
          {switchOptions.length > 1 && onSwitchPerson ? (
            <select
              aria-label="Switch connected person"
              value={membershipId}
              onChange={(e) => onSwitchPerson(Number(e.target.value))}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
            >
              {switchOptions.map((opt) => (
                <option key={opt.membershipId} value={opt.membershipId}>
                  Switch: {opt.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isMutual && onShareBack ? (
            <button
              type="button"
              onClick={onShareBack}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              Share My Health Back
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onLeave(overview)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            Leave
          </button>
        </div>
      </div>

      {/* Compact Person Header */}
      <div className="flex flex-col gap-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="grid h-13 w-13 shrink-0 place-items-center rounded-2xl bg-emerald-50 px-3.5 py-3 text-base font-bold text-emerald-700">
            {initials(overview.owner_name)}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{overview.owner_name}</h2>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1",
                  isMutual
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                    : "bg-blue-50 text-claro-blue ring-blue-200"
                )}
              >
                {isMutual ? "↔ Mutual" : "← Shared with you"}
              </span>
              {(overview.profile?.identity.blood_group || overview.emergency_profile?.blood_group) ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                  <Droplets className="h-3 w-3" aria-hidden />
                  {overview.profile?.identity.blood_group || overview.emergency_profile?.blood_group}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {overview.circle_name} · Sharing {overview.allowed_permissions.length} of 8 areas
              {overview.profile?.identity.age ? ` · ${overview.profile.identity.age} yrs` : ""}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSubTab("ai")}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 print:hidden"
        >
          <Sparkles className="h-4 w-4" aria-hidden />
          Ask AI about {overview.owner_name.split(" ")[0]}
        </button>
      </div>

      {/* 4 Clean Sub-Tabs */}
      <nav
        className="flex gap-6 overflow-x-auto border-b border-slate-200 print:hidden"
        role="tablist"
        aria-label="Loved one health sections"
      >
        {[
          { key: "overview" as SubTab, label: "Overview" },
          { key: "ai" as SubTab, label: "Ask AI" },
          { key: "analysis" as SubTab, label: "Full Analysis" },
          { key: "doctor" as SubTab, label: "Doctor & Emergency" }
        ].map((item) => {
          const active = subTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(item.key)}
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

      {/* SUB-TAB 1: 5-SECOND OVERVIEW */}
      {subTab === "overview" ? (
        <div className="space-y-4">
          {overview.care_brief ? (
            <section
              className={cn(
                "rounded-3xl border p-5 shadow-sm",
                overview.care_brief.status === "attention"
                  ? "border-amber-200 bg-amber-50/70"
                  : overview.care_brief.status === "limited"
                    ? "border-blue-200 bg-blue-50/60"
                    : "border-emerald-200 bg-emerald-50/60"
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    5-Second Status Glance
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">
                    {overview.care_brief.headline}
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-700">{overview.care_brief.summary}</p>
                </div>
                <ReadAloudButton text={briefSpeakText} />
              </div>
              {overview.care_brief.highlights.length ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {overview.care_brief.highlights.map((h) => (
                    <li
                      key={h}
                      className="rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-slate-800 ring-1 ring-slate-200/80"
                    >
                      {h}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {/* Allergies & Critical Alerts */}
          {(allergies.length > 0 || criticalWarnings.length > 0) ? (
            <div className="space-y-2">
              {allergies.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                  <strong className="uppercase">Allergies:</strong>
                  {allergies.map((a, idx) => (
                    <span key={`${a.name}-${idx}`} className="font-semibold">
                      {a.name}
                      {a.severity ? ` (${a.severity})` : ""}
                      {idx < allergies.length - 1 ? "," : ""}
                    </span>
                  ))}
                </div>
              ) : null}
              {criticalWarnings.slice(0, 2).map((w, idx) => (
                <div
                  key={`${w.title}-${idx}`}
                  className="rounded-2xl border border-red-200 bg-red-50/80 px-4 py-2.5 text-xs text-red-900"
                >
                  <strong className="uppercase">{w.severity}:</strong> {w.title} — {w.message}
                </div>
              ))}
            </div>
          ) : null}

          {/* 3 Visual Snapshot Tiles */}
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setAnalysisSection("reports");
                setSubTab("analysis");
              }}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-claro-blue/50"
            >
              <p className="text-xs font-medium text-slate-500">Latest Health Score</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {latestReport?.health_score !== undefined && latestReport?.health_score !== null
                  ? `${latestReport.health_score}/100`
                  : allowedSet.has("reports")
                    ? "No reports"
                    : "Hidden"}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {latestReport?.document_title || (allowedSet.has("reports") ? "Upload a lab report" : "Not shared")}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setAnalysisSection("medicines");
                setSubTab("analysis");
              }}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-claro-blue/50"
            >
              <p className="text-xs font-medium text-slate-500">Active Medicines</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {allowedSet.has("medications") ? activeMeds.length : "Hidden"}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {allowedSet.has("medications")
                  ? criticalWarnings.length
                    ? `${criticalWarnings.length} high/critical alert(s)`
                    : "No urgent alerts"
                  : "Not shared"}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setAnalysisSection("daily");
                setSubTab("analysis");
              }}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-claro-blue/50"
            >
              <p className="text-xs font-medium text-slate-500">This Week</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">
                {overview.weekly_progress
                  ? `${overview.weekly_progress.improved.length} ↑ · ${overview.weekly_progress.needs_attention.length} ↓`
                  : allowedSet.has("symptoms") || allowedSet.has("journal")
                    ? "Steady"
                    : "Hidden"}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {overview.weekly_progress
                  ? `${overview.weekly_progress.improved.length} improved, ${overview.weekly_progress.needs_attention.length} to watch`
                  : "Daily health tracking"}
              </p>
            </button>
          </div>

          {/* Top Abnormal Lab Markers */}
          {topAbnormal.length > 0 ? (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Markers Out of Normal Range
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setAnalysisSection("reports");
                    setSubTab("analysis");
                  }}
                  className="text-xs font-semibold text-claro-blue hover:underline"
                >
                  See full reports →
                </button>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {topAbnormal.slice(0, 6).map((bm, idx) => (
                  <div
                    key={`${bm.name}-${idx}`}
                    className="rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-900">{bm.name}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1",
                          statusPill(bm.status)
                        )}
                      >
                        {bm.status}
                      </span>
                    </div>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {bm.value} <span className="text-xs font-normal text-slate-500">{bm.unit}</span>
                    </p>
                    {bm.normal_range ? (
                      <p className="text-[11px] text-slate-500">Normal: {bm.normal_range}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Quick AI Jump Card */}
          <button
            type="button"
            onClick={() => setSubTab("ai")}
            className="flex w-full items-center justify-between gap-4 rounded-3xl border border-blue-200/80 bg-blue-50/50 p-5 text-left transition hover:bg-blue-50"
          >
            <div className="flex items-center gap-3.5">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-claro-blue text-white">
                <Bot className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Short on time? Ask AI about {overview.owner_name.split(" ")[0]}
                </p>
                <p className="text-xs text-slate-600">
                  Get instant, plain-language answers strictly from shared records.
                </p>
              </div>
            </div>
            <span className="shrink-0 text-sm font-semibold text-claro-blue">Ask →</span>
          </button>

          {hiddenPerms.length > 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              Hidden by {overview.owner_name}: {hiddenPerms.map((p) => ALL_PERM_LABELS[p]).join(", ")}.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* SUB-TAB 2: DEDICATED CARE CIRCLE AI */}
      {subTab === "ai" ? (
        <section className="flex h-[540px] flex-col rounded-3xl border border-slate-200/80 bg-white shadow-sm">
          {/* Transparency header */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-600">
            <span>
              Reading:{" "}
              <strong>{activeReports.length} report{activeReports.length === 1 ? "" : "s"}</strong> ·{" "}
              <strong>{activeMeds.length} active med{activeMeds.length === 1 ? "" : "s"}</strong> ·{" "}
              <strong>{allergies.length} allerg{allergies.length === 1 ? "y" : "ies"}</strong>
              {hiddenPerms.length > 0 ? (
                <span className="text-slate-400">
                  {" "}· Hidden: {hiddenPerms.slice(0, 3).map((p) => ALL_PERM_LABELS[p]).join(", ")}
                  {hiddenPerms.length > 3 ? ` +${hiddenPerms.length - 3}` : ""}
                </span>
              ) : null}
            </span>
            {messages.length > 0 ? (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
              >
                + New chat
              </button>
            ) : null}
          </div>

          {/* Scrollable message area */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                  <Sparkles className="h-6 w-6" aria-hidden />
                </span>
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  Ask anything about {overview.owner_name}&rsquo;s shared health
                </h3>
                <p className="mt-1 max-w-md text-xs leading-5 text-slate-500">
                  I read only the sections {overview.owner_name} has shared with you, separate active from past medicines, and never diagnose or prescribe.
                </p>
                <div className="mt-5 flex max-w-xl flex-wrap justify-center gap-2">
                  {smartPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-full border border-blue-200 bg-blue-50/70 px-3.5 py-1.5 text-xs font-medium text-claro-blue transition hover:bg-blue-100"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex flex-col",
                    msg.role === "user" ? "items-end" : "items-start"
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-4 py-3 text-sm",
                      msg.role === "user"
                        ? "bg-claro-blue text-white"
                        : "border border-slate-200/80 bg-slate-50/70 text-slate-800"
                    )}
                  >
                    {msg.role === "user" ? (
                      <p>{msg.content}</p>
                    ) : (
                      <>
                        {msg.safety_flags && msg.safety_flags.length > 0 ? (
                          <div className="mb-2 flex items-center gap-1.5 rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800">
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                            Urgent safety reminder
                          </div>
                        ) : null}
                        <AiMessageBody content={msg.content} />
                        <div className="mt-2.5 flex items-center gap-2 border-t border-slate-200/60 pt-2">
                          <ReadAloudButton text={msg.content} />
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(msg.content);
                              setCopiedMsgId(msg.id);
                              window.setTimeout(() => setCopiedMsgId(""), 1800);
                            }}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden />
                            )}
                            {copiedMsgId === msg.id ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
            {asking ? (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-claro-blue" aria-hidden />
                Reviewing {overview.owner_name.split(" ")[0]}&rsquo;s shared records...
              </div>
            ) : null}
            <div ref={chatBottomRef} />
          </div>

          {/* Input composer */}
          <form
            onSubmit={handleFormSubmit}
            className="flex shrink-0 items-center gap-2 border-t border-slate-100 px-4 py-3"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask about ${overview.owner_name.split(" ")[0]}'s reports, medicines, or symptoms...`}
              className="min-h-11 flex-1 rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden />
              Send
            </button>
          </form>
        </section>
      ) : null}

      {/* SUB-TAB 3: FULL ANALYSIS */}
      {subTab === "analysis" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 print:hidden">
            {[
              { key: "reports" as AnalysisSection, label: "Reports & Biomarkers", show: Boolean(overview.reports) },
              { key: "medicines" as AnalysisSection, label: "Medicines & Safety", show: Boolean(overview.medications) },
              { key: "trends" as AnalysisSection, label: "Trends", show: Boolean(overview.trends) },
              {
                key: "daily" as AnalysisSection,
                label: "Daily & Plans",
                show: Boolean(overview.symptoms || overview.journal || overview.weekly_progress || overview.lifestyle_plans)
              }
            ]
              .filter((item) => item.show)
              .map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setAnalysisSection(item.key)}
                  className={cn(
                    "rounded-full border px-4 py-1.5 text-xs font-semibold transition",
                    analysisSection === item.key
                      ? "border-claro-blue bg-claro-blue text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  {item.label}
                </button>
              ))}
          </div>

          {/* REPORTS & BIOMARKERS */}
          {analysisSection === "reports" && overview.reports ? (
            <div className="space-y-3">
              {activeReports.length ? (
                activeReports.map((report) => {
                  const open = expandedReportId === report.id;
                  return (
                    <article
                      key={report.id}
                      className="rounded-3xl border border-slate-200/80 bg-white shadow-sm"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedReportId(open ? null : report.id)}
                        className="flex w-full items-center justify-between gap-3 p-5 text-left"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <FileHeart className="h-4 w-4 text-claro-mint" aria-hidden />
                            <h4 className="text-sm font-semibold text-slate-900">
                              {report.document_title}
                            </h4>
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1",
                                statusPill(report.health_status)
                              )}
                            >
                              {report.health_score !== null ? `${report.health_score}/100 · ` : ""}
                              {report.health_status.replaceAll("_", " ")}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            {report.source_date ? formatLocalDate(report.source_date) : "Current"} ·{" "}
                            {(report.biomarkers ?? []).length} biomarker(s)
                          </p>
                        </div>
                        {open ? (
                          <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
                        )}
                      </button>

                      {open ? (
                        <div className="space-y-4 border-t border-slate-100 p-5">
                          {report.overall_summary ? (
                            <p className="rounded-2xl bg-blue-50/50 p-3.5 text-sm leading-6 text-slate-700">
                              {report.overall_summary}
                            </p>
                          ) : null}

                          {report.biomarkers && report.biomarkers.length > 0 ? (
                            <div className="overflow-x-auto rounded-2xl border border-slate-100">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                                  <tr>
                                    <th className="px-3.5 py-2.5">Marker</th>
                                    <th className="px-3.5 py-2.5">Value</th>
                                    <th className="px-3.5 py-2.5">Normal Range</th>
                                    <th className="px-3.5 py-2.5">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {report.biomarkers.map((bm, idx) => (
                                    <tr key={`${bm.name}-${idx}`}>
                                      <td className="px-3.5 py-2.5">
                                        <p className="font-semibold text-slate-900">{bm.name}</p>
                                        {bm.summary ? (
                                          <p className="text-[11px] text-slate-500">{bm.summary}</p>
                                        ) : null}
                                      </td>
                                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                                        {bm.value} {bm.unit}
                                      </td>
                                      <td className="px-3.5 py-2.5 text-slate-500">
                                        {bm.normal_range || "—"}
                                      </td>
                                      <td className="px-3.5 py-2.5">
                                        <span
                                          className={cn(
                                            "inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1",
                                            statusPill(bm.status)
                                          )}
                                        >
                                          {bm.status}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : null}

                          <div className="grid gap-3 md:grid-cols-2">
                            {report.food_guidance && report.food_guidance.length > 0 ? (
                              <div className="rounded-2xl bg-emerald-50/50 p-3.5">
                                <p className="text-xs font-semibold text-emerald-900">Food guidance</p>
                                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                                  {report.food_guidance.map((g, i) => (
                                    <li key={i}>{g}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            {report.lifestyle_guidance && report.lifestyle_guidance.length > 0 ? (
                              <div className="rounded-2xl bg-slate-50 p-3.5">
                                <p className="text-xs font-semibold text-slate-900">Lifestyle guidance</p>
                                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                                  {report.lifestyle_guidance.map((g, i) => (
                                    <li key={i}>{g}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </div>

                          {report.doctor_prompts && report.doctor_prompts.length > 0 ? (
                            <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-3.5">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-semibold text-claro-blue">
                                  Suggested doctor questions
                                </p>
                                <CopyQuestionsButton questions={report.doctor_prompts} />
                              </div>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                                {report.doctor_prompts.map((q, i) => (
                                  <li key={i}>{q}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })
              ) : (
                <p className="rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
                  No current lab reports shared yet.
                </p>
              )}

              {overview.reports.archived.length > 0 ? (
                <details className="rounded-3xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                    Earlier / Archived Reports ({overview.reports.archived.length})
                  </summary>
                  <ul className="mt-3 divide-y divide-slate-100">
                    {overview.reports.archived.map((r) => (
                      <li key={r.id} className="flex items-center justify-between py-2 text-xs text-slate-600">
                        <span>
                          {r.document_title}
                          {r.source_date ? ` · ${formatLocalDate(r.source_date)}` : ""}
                        </span>
                        <span>{r.health_score !== null ? `${r.health_score}/100` : r.health_status}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}

          {/* MEDICINES & SAFETY */}
          {analysisSection === "medicines" && overview.medications ? (
            <div className="space-y-4">
              {overview.medications.mismatch_flags.map((flag) => (
                <div
                  key={flag}
                  className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                  {humanizeFlag(flag)}
                </div>
              ))}

              {overview.medications.warnings.map((w, idx) => (
                <div
                  key={`${w.title}-${idx}`}
                  className={cn(
                    "rounded-2xl border px-4 py-3 text-xs",
                    w.severity === "critical" || w.severity === "high"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  )}
                >
                  <p className="font-semibold">
                    <span className="uppercase">{w.severity}:</span> {w.title}
                    {w.medicine ? ` (${w.medicine})` : ""}
                  </p>
                  <p className="mt-0.5">{w.message}</p>
                  {w.action_prompt ? <p className="mt-1 font-medium">{w.action_prompt}</p> : null}
                </div>
              ))}

              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Active Today ({activeMeds.length})
                </h4>
                {activeMeds.length ? (
                  activeMeds.map((m) => (
                    <article
                      key={m.id}
                      className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h5 className="text-base font-semibold text-slate-900">
                            {m.brand_name}{" "}
                            <span className="text-sm font-normal text-slate-500">{m.strength}</span>
                          </h5>
                          <p className="text-xs text-slate-500">
                            {[m.active_ingredient, m.purpose].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          {[m.dosage, m.frequency].filter(Boolean).join(" · ") || "Active"}
                        </span>
                      </div>
                      {m.usage_guidance ? (
                        <p className="mt-2.5 text-xs leading-5 text-slate-700">{m.usage_guidance}</p>
                      ) : null}
                      {(m.food_warnings?.length || m.alcohol_warning || m.driving_warning) ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                          {m.food_warnings?.map((fw, i) => (
                            <span key={i} className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">
                              Food: {fw}
                            </span>
                          ))}
                          {m.alcohol_warning ? (
                            <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-rose-700">
                              Alcohol: {m.alcohol_warning}
                            </span>
                          ) : null}
                          {m.driving_warning ? (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">
                              Driving: {m.driving_warning}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                      {m.side_effects && m.side_effects.length > 0 ? (
                        <p className="mt-2 text-[11px] text-slate-500">
                          <strong>Possible side effects:</strong> {m.side_effects.join(", ")}
                        </p>
                      ) : null}
                    </article>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">No active medicines on record.</p>
                )}
              </div>

              {pastMeds.length > 0 ? (
                <details className="rounded-3xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                    Past / Stopped / Expired Medicines ({pastMeds.length})
                  </summary>
                  <ul className="mt-3 divide-y divide-slate-100">
                    {pastMeds.map((m) => (
                      <li key={m.id} className="py-2 text-xs text-slate-600">
                        <strong className="text-slate-800">{m.brand_name}</strong>{" "}
                        {m.strength} · <span className="capitalize">{m.user_status.replaceAll("_", " ")}</span>
                        {m.user_reason ? ` — ${m.user_reason}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          ) : null}

          {/* TRENDS */}
          {analysisSection === "trends" && overview.trends ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {overview.trends.length ? (
                overview.trends.map((t, idx) => (
                  <div
                    key={`${t.biomarker}-${idx}`}
                    className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{t.biomarker}</p>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ring-1",
                          statusPill(t.label)
                        )}
                      >
                        {t.label.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="mt-2 text-2xl font-bold text-slate-900">
                      {t.latest_value} <span className="text-xs font-normal text-slate-500">{t.unit}</span>
                    </p>
                    {t.first_value !== null && t.first_value !== undefined ? (
                      <p className="text-[11px] text-slate-500">
                        From {t.first_value} {t.unit}
                        {t.delta !== null && t.delta !== undefined ? ` (${t.delta > 0 ? "+" : ""}${t.delta})` : ""}
                      </p>
                    ) : null}
                    {t.risk_awareness?.length ? (
                      <p className="mt-2 text-xs leading-5 text-slate-600">{t.risk_awareness[0]}</p>
                    ) : null}
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">No trend insights generated yet.</p>
              )}
            </div>
          ) : null}

          {/* DAILY & LIFESTYLE PLANS */}
          {analysisSection === "daily" ? (
            <div className="space-y-4">
              {overview.weekly_progress ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Activity className="h-4 w-4 text-emerald-600" aria-hidden />
                    <h4 className="text-sm font-semibold">This Week&rsquo;s Progress</h4>
                  </div>
                  {overview.weekly_progress.mismatch_messages?.map((msg) => (
                    <p
                      key={msg}
                      className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900"
                    >
                      {msg}
                    </p>
                  ))}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {overview.weekly_progress.improved.map((i) => (
                      <span
                        key={`i-${i.metric}`}
                        className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"
                      >
                        ↑ {i.metric}: {i.current}{i.unit}
                      </span>
                    ))}
                    {overview.weekly_progress.needs_attention.map((i) => (
                      <span
                        key={`w-${i.metric}`}
                        className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                      >
                        Watch {i.metric}: {i.current}{i.unit}
                      </span>
                    ))}
                  </div>
                </section>
              ) : null}

              {overview.symptoms && overview.symptoms.length > 0 ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <h4 className="text-sm font-semibold text-slate-900">Symptoms</h4>
                  <div className="mt-3 space-y-2">
                    {overview.symptoms.map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {s.symptom}{" "}
                            <span className="font-normal text-slate-500">
                              · {s.ended_at ? "Resolved" : "Ongoing"}
                              {s.pain_level !== null ? ` · Pain ${s.pain_level}/10` : ""}
                            </span>
                          </p>
                          {s.notes ? <p className="mt-0.5 text-slate-600">{s.notes}</p> : null}
                        </div>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ring-1",
                            statusPill(s.severity)
                          )}
                        >
                          {s.severity}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {overview.journal && overview.journal.length > 0 ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-900">
                    <BookOpen className="h-4 w-4 text-claro-blue" aria-hidden />
                    <h4 className="text-sm font-semibold">Recent Journal Check-Ins</h4>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {overview.journal.slice(0, 6).map((e, i) => (
                      <div key={i} className="rounded-2xl bg-slate-50 p-3.5 text-xs">
                        <p className="font-semibold text-slate-900">
                          {e.title || formatLocalDate(e.entry_date)}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {[
                            formatLocalDate(e.entry_date),
                            e.mood !== null ? `Mood ${e.mood}/10` : null,
                            e.sleep_hours ? `${e.sleep_hours}h sleep` : null,
                            e.systolic_bp && e.diastolic_bp ? `BP ${e.systolic_bp}/${e.diastolic_bp}` : null,
                            e.blood_sugar_mg_dl ? `Sugar ${e.blood_sugar_mg_dl}` : null
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {e.notes ? <p className="mt-1 text-slate-600">{e.notes}</p> : null}
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {overview.lifestyle_plans && overview.lifestyle_plans.length > 0 ? (
                <section className="grid gap-3 md:grid-cols-2">
                  {overview.lifestyle_plans.map((plan) => (
                    <article
                      key={plan.id}
                      className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-center gap-2 text-slate-900">
                        <Utensils className="h-4 w-4 text-claro-mint" aria-hidden />
                        <span className="text-[11px] font-semibold uppercase text-claro-mint">
                          {plan.plan_type} plan
                        </span>
                      </div>
                      <h5 className="mt-1 text-sm font-semibold text-slate-900">{plan.title}</h5>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{plan.summary}</p>
                      {plan.recommendations.length > 0 ? (
                        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700">
                          {plan.recommendations.slice(0, 4).map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  ))}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* SUB-TAB 4: DOCTOR & EMERGENCY */}
      {subTab === "doctor" ? (
        <div className="space-y-4">
          {overview.doctor_summary ? (
            <section className="rounded-3xl border border-blue-200/80 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-slate-900">
                  <Stethoscope className="h-5 w-5 text-claro-blue" aria-hidden />
                  <h3 className="text-base font-semibold">{overview.doctor_summary.title}</h3>
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                  {overview.doctor_summary.narrative?.executive_brief ? (
                    <ReadAloudButton text={overview.doctor_summary.narrative.executive_brief} />
                  ) : null}
                  {overview.doctor_summary.questions_for_doctor.length ? (
                    <CopyQuestionsButton questions={overview.doctor_summary.questions_for_doctor} />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden />
                    Print
                  </button>
                </div>
              </div>
              {overview.doctor_summary.narrative?.executive_brief ? (
                <p className="mt-3 rounded-2xl bg-blue-50/50 p-4 text-sm leading-6 text-slate-800">
                  {overview.doctor_summary.narrative.executive_brief}
                </p>
              ) : null}
              {overview.doctor_summary.narrative?.priority_findings?.length ? (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {overview.doctor_summary.narrative.priority_findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              ) : null}
              {overview.doctor_summary.questions_for_doctor.length ? (
                <div className="mt-4 rounded-2xl bg-emerald-50/50 p-4">
                  <p className="text-xs font-semibold uppercase text-emerald-900">
                    Questions for the Doctor
                  </p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-800">
                    {overview.doctor_summary.questions_for_doctor.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </section>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              {allowedSet.has("doctor_summary")
                ? `${overview.owner_name} hasn't generated a doctor summary yet.`
                : `Doctor summaries aren't currently shared by ${overview.owner_name}.`}
            </div>
          )}

          {emergencyData ? (
            <section className="rounded-3xl border-2 border-rose-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-rose-700">
                  <HeartPulse className="h-5 w-5" aria-hidden />
                  <h3 className="text-base font-bold uppercase tracking-wide">Emergency Card</h3>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-sm font-bold text-rose-800">
                  <Droplets className="h-4 w-4" aria-hidden />
                  Blood: {emergencyData.blood_group || "Not set"}
                </span>
              </div>

              {emergencyData.allergies && emergencyData.allergies.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {emergencyData.allergies.map((a, idx) => (
                    <span
                      key={`${a.name}-${idx}`}
                      className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-800 ring-1 ring-red-200"
                    >
                      Allergy: {a.name}
                      {a.severity ? ` (${a.severity})` : ""}
                    </span>
                  ))}
                </div>
              ) : null}

              {emergencyData.known_diseases && emergencyData.known_diseases.length > 0 ? (
                <p className="mt-3 text-xs text-slate-700">
                  <strong>Conditions:</strong>{" "}
                  {emergencyData.known_diseases.map((c) => c.name).join(", ")}
                </p>
              ) : null}

              {emergencyData.emergency_contacts && emergencyData.emergency_contacts.length > 0 ? (
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {emergencyData.emergency_contacts.map((c, idx) => (
                    <div
                      key={`${c.name}-${idx}`}
                      className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{c.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {[c.relation, c.phone].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                          aria-label={`Call ${c.name}`}
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden />
                        </a>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
