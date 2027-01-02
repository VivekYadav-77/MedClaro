"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Droplets,
  Eye,
  FileHeart,
  HeartPulse,
  Loader2,
  Lock,
  LogOut,
  MoreHorizontal,
  Phone,
  Pill,
  Printer,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Syringe,
  TrendingUp,
  Utensils,
  Watch,
  X
} from "lucide-react";
import {
  CopyQuestionsButton,
  DocumentPreviewDrawer,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { LoadingState } from "@/components/app-states";
import { UserAvatar } from "@/components/user-avatar";
import { API_URL, apiGet, apiJson } from "@/lib/api";
import { cn } from "@/lib/ui";

export type SharedPermissionKey =
  | "profile"
  | "reports"
  | "trends"
  | "medications"
  | "symptoms"
  | "journal"
  | "care_schedule"
  | "wearables"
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
  insurance?: Array<{
    provider_name: string;
    policy_number: string;
    coverage_type?: string;
    emergency_claim_phone?: string;
    valid_until?: string | null;
  }>;
  doctor_contacts?: Array<{
    doctor_name: string;
    specialty?: string;
    clinic?: string;
    phone?: string;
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
  owner_avatar_url?: string | null;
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
      document_id?: number;
      document_title: string;
      original_filename?: string;
      content_type?: string;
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
  }> | null;
  medications: {
    active: Array<{
      id: number;
      document_id?: number;
      original_filename?: string;
      content_type?: string;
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
    improved: Array<{ metric: string; current: number; unit: string }>;
    needs_attention: Array<{ metric: string; current: number; unit: string }>;
    mismatch_messages: string[];
  } | null;
  lifestyle_plans?: Array<{
    id: number;
    plan_type: string;
    title: string;
    summary: string;
    recommendations: string[];
  }> | null;
  doctor_summary: {
    id: number;
    title: string;
    generated_at: string;
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
    };
    questions_for_doctor: string[];
  } | null;
  care_schedule?: {
    appointments: Array<{
      id: number;
      title: string;
      doctor_name: string;
      specialty: string;
      clinic: string;
      appointment_at: string;
    }>;
    vaccinations: Array<{
      id: number;
      vaccine_name: string;
      dose_label: string;
      status: string;
      administered_on: string | null;
      next_due_on: string | null;
      provider: string;
      is_overdue: boolean;
      is_due_soon: boolean;
    }>;
    overdue_count: number;
    due_or_overdue_count: number;
  } | null;
  wearables?: {
    weekly_averages: {
      avg_steps?: number | null;
      avg_sleep_hours?: number | null;
      avg_resting_heart_rate?: number | null;
      avg_spo2_percent?: number | null;
    };
    recent_days: Array<{
      recorded_on: string;
      steps: number | null;
      sleep_hours: string | null;
      resting_heart_rate: number | null;
      spo2_percent: string | null;
      active_minutes: number | null;
    }>;
  } | null;
  emergency_profile: EmergencyProfile | null;
};

type SimpleTab = "snapshot" | "records";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  safety_flags?: string[];
};

const ALL_PERM_LABELS: Record<SharedPermissionKey, string> = {
  profile: "Profile",
  reports: "Lab reports",
  trends: "Trends",
  medications: "Medicines",
  symptoms: "Symptoms",
  journal: "Journal",
  care_schedule: "Visits & vaccines",
  wearables: "Activity & sleep",
  doctor_summary: "Doctor summary",
  emergency_profile: "Emergency"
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
  if (flag.startsWith("taking_expired_rx:")) return `Taking expired prescription: ${flag.split(":")[1]}`;
  if (flag.startsWith("stopped_for_side_effect:")) return `Stopped for side effects: ${flag.split(":")[1]}`;
  if (flag === "feels_worse_despite_stable_metrics") return "Feels worse despite steady numbers";
  if (flag === "feels_better_despite_worsening_metrics") return "Feels better while metrics slipped";
  return flag.replaceAll("_", " ");
}

function renderBoldInline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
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
  return (
    <div className="space-y-1.5 text-sm leading-6 text-slate-700">
      {content.split("\n").map((raw, idx) => {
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
  switchOptions = [],
  onSwitchPerson,
  onBack,
  onShareBack,
  onLeave
}: {
  membershipId: number;
  token: string;
  isMutual: boolean;
  switchOptions?: Array<{ membershipId: number; name: string }>;
  onSwitchPerson?: (membershipId: number) => void;
  onBack: () => void;
  onShareBack?: () => void;
  onLeave: (overview: SharedOverview) => void;
}) {
  const [overview, setOverview] = useState<SharedOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<SimpleTab>("snapshot");
  const [menuOpen, setMenuOpen] = useState(false);

  // Stacked accordion state inside "All Records"
  const [openSection, setOpenSection] = useState<string>("reports");
  const [previewDoc, setPreviewDoc] = useState<{
    id: number;
    title: string;
    filename?: string;
    contentType?: string;
  } | null>(null);

  // Always-visible AI bar state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setQuestion("");
    setMenuOpen(false);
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
      if (data.reports) setOpenSection("reports");
      else if (data.medications) setOpenSection("medicines");
      else if (data.trends) setOpenSection("trends");
      else setOpenSection("daily");
    } catch {
      setError("Could not load this person's health records right now.");
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, [membershipId, token]);

  useEffect(() => {
    if (messages.length || asking) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, asking]);

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || asking) return;
    setQuestion("");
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
          content: "Sorry, I couldn't answer that right now. Please try again."
        }
      ]);
    } finally {
      setAsking(false);
    }
  }

  function onSubmitAi(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(question);
  }

  if (loading) return <LoadingState title="Opening health space..." />;

  if (error && !overview) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Family Care
        </button>
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error}
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const firstName = overview.owner_name.split(" ")[0];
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

  const bloodGroup =
    overview.profile?.identity.blood_group || overview.emergency_profile?.blood_group || "";

  const briefSpeakText = overview.care_brief
    ? [overview.care_brief.headline, overview.care_brief.summary, ...overview.care_brief.highlights]
        .filter(Boolean)
        .join(". ")
    : "";

  const emergencyData =
    overview.emergency_profile ??
    (overview.profile
      ? {
          blood_group: overview.profile.identity.blood_group,
          allergies: overview.profile.allergies,
          known_diseases: overview.profile.known_conditions.map((c) => ({ name: c.name, status: c.status })),
          current_medicines: activeMeds.map((m) => ({ brand_name: m.brand_name, strength: m.strength })),
          emergency_contacts: overview.profile.emergency_contacts
        }
      : null);

  return (
    <div className="space-y-5">
      {/* Calm Single Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            aria-label="Back to Family Care"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <UserAvatar
            srcOverride={overview.owner_avatar_url}
            user={{
              id: 0,
              username: overview.owner_name,
              email: "",
              display_name: overview.owner_name
            }}
            size="md"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-900">{overview.owner_name}</h2>
              {bloodGroup ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                  <Droplets className="h-3 w-3" aria-hidden />
                  {bloodGroup}
                </span>
              ) : null}
              {isMutual ? (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Mutual
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500">
              {overview.allowed_permissions.length} of {Object.keys(ALL_PERM_LABELS).length} areas shared
            </p>
          </div>
        </div>

        <div className="relative flex items-center gap-2">
          {switchOptions.length > 1 && onSwitchPerson ? (
            <select
              aria-label="Switch family member"
              value={membershipId}
              onChange={(e) => onSwitchPerson(Number(e.target.value))}
              className="min-h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
            >
              {switchOptions.map((opt) => (
                <option key={opt.membershipId} value={opt.membershipId}>
                  {opt.name}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            aria-label="More actions"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>

          {menuOpen ? (
            <div className="absolute right-0 top-12 z-20 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
              {!isMutual && onShareBack ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onShareBack();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                  Share my health back
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void loadOverview();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                Refresh records
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLeave(overview);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden />
                Leave connection
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* ALWAYS-VISIBLE AI BAR (Zero Tab Hunting!) */}
      <section className="rounded-3xl border border-blue-200/80 bg-white p-4 shadow-sm print:hidden">
        <form onSubmit={onSubmitAi} className="flex items-center gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-claro-blue">
            <Sparkles className="h-4 w-4" aria-hidden />
          </span>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask AI anything about ${firstName}...`}
            className="min-h-10 flex-1 rounded-xl bg-transparent px-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus-visible:outline-none"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}
            Ask
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-11">
          <div className="flex flex-wrap gap-1.5">
            {["3-line summary", "Any risks?", "Doctor questions"].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void sendQuestion(`Give me ${chip.toLowerCase()} for ${firstName}.`)}
                className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-blue-50 hover:text-claro-blue"
              >
                {chip}
              </button>
            ))}
          </div>
          {messages.length > 0 ? (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-slate-600"
            >
              <X className="h-3 w-3" aria-hidden />
              Clear chat
            </button>
          ) : null}
        </div>

        {/* Inline Expandable AI Reply Area */}
        {(messages.length > 0 || asking) ? (
          <div className="mt-3 max-h-[300px] space-y-3 overflow-y-auto border-t border-slate-100 pt-3">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn("flex flex-col", msg.role === "user" ? "items-end" : "items-start")}
              >
                <div
                  className={cn(
                    "max-w-[90%] rounded-2xl px-4 py-2.5 text-sm",
                    msg.role === "user"
                      ? "bg-claro-blue text-white"
                      : "bg-slate-50 text-slate-800"
                  )}
                >
                  {msg.role === "user" ? (
                    <p>{msg.content}</p>
                  ) : (
                    <>
                      {msg.safety_flags && msg.safety_flags.length > 0 ? (
                        <div className="mb-1.5 flex items-center gap-1.5 rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-800">
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                          Urgent safety reminder
                        </div>
                      ) : null}
                      <AiMessageBody content={msg.content} />
                      <div className="mt-2 flex items-center gap-2 border-t border-slate-200/60 pt-2">
                        <ReadAloudButton text={msg.content} />
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(msg.content);
                            setCopiedId(msg.id);
                            window.setTimeout(() => setCopiedId(""), 1800);
                          }}
                          className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600"
                        >
                          {copiedId === msg.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                          {copiedId === msg.id ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}
            {asking ? (
              <p className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-claro-blue" aria-hidden />
                Checking {firstName}&rsquo;s shared records...
              </p>
            ) : null}
            <div ref={chatEndRef} />
            <p className="text-[11px] text-slate-400">
              AI only reads shared sections ({overview.allowed_permissions.length}/8)
              {hiddenPerms.length ? ` · Hidden: ${hiddenPerms.map((p) => ALL_PERM_LABELS[p]).join(", ")}` : ""}
            </p>
          </div>
        ) : null}
      </section>

      {/* ONLY 2 CLEAN TABS */}
      <nav
        className="flex gap-6 border-b border-slate-200 print:hidden"
        role="tablist"
        aria-label="Health view"
      >
        {[
          { key: "snapshot" as SimpleTab, label: "Health Snapshot" },
          { key: "records" as SimpleTab, label: "All Records" }
        ].map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={cn(
                "relative pb-3 text-sm font-semibold transition",
                active ? "text-claro-blue" : "text-slate-500 hover:text-slate-800"
              )}
            >
              {item.label}
              {active ? <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-claro-blue" /> : null}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: 5-SECOND HEALTH SNAPSHOT */}
      {tab === "snapshot" ? (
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
                  <h3 className="text-base font-semibold text-slate-900">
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

          {(allergies.length > 0 || criticalWarnings.length > 0) ? (
            <div className="space-y-2">
              {allergies.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-xs text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                  <strong className="uppercase">Allergies:</strong>
                  {allergies.map((a, idx) => (
                    <span key={idx} className="font-semibold">
                      {a.name}{a.severity ? ` (${a.severity})` : ""}
                      {idx < allergies.length - 1 ? "," : ""}
                    </span>
                  ))}
                </div>
              ) : null}
              {criticalWarnings.slice(0, 2).map((w, idx) => (
                <div key={idx} className="rounded-2xl border border-red-200 bg-red-50/80 px-4 py-2.5 text-xs text-red-900">
                  <strong className="uppercase">{w.severity}:</strong> {w.title} — {w.message}
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Latest Health Score</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {latestReport?.health_score !== undefined && latestReport?.health_score !== null
                  ? `${latestReport.health_score}/100`
                  : allowedSet.has("reports") ? "—" : "Hidden"}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {latestReport?.document_title || (allowedSet.has("reports") ? "No reports yet" : "Not shared")}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Active Medicines</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {allowedSet.has("medications") ? activeMeds.length : "Hidden"}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {allowedSet.has("medications")
                  ? activeMeds.slice(0, 2).map((m) => m.brand_name).join(", ") || "None active"
                  : "Not shared"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">This Week</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {overview.weekly_progress
                  ? `${overview.weekly_progress.improved.length} ↑ · ${overview.weekly_progress.needs_attention.length} ↓`
                  : allowedSet.has("symptoms") || allowedSet.has("journal") ? "Steady" : "Hidden"}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {overview.weekly_progress
                  ? `${overview.weekly_progress.improved.length} improved, ${overview.weekly_progress.needs_attention.length} watch`
                  : "Daily health tracking"}
              </p>
            </div>
          </div>

          {topAbnormal.length > 0 ? (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Markers to Watch</h3>
                <button
                  type="button"
                  onClick={() => {
                    setOpenSection("reports");
                    setTab("records");
                  }}
                  className="text-xs font-semibold text-claro-blue hover:underline"
                >
                  Open full reports →
                </button>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {topAbnormal.slice(0, 6).map((bm, idx) => (
                  <div key={idx} className="rounded-2xl bg-slate-50 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-900">{bm.name}</p>
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1", statusPill(bm.status))}>
                        {bm.status}
                      </span>
                    </div>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {bm.value} <span className="text-xs font-normal text-slate-500">{bm.unit}</span>
                    </p>
                    {bm.normal_range ? <p className="text-[11px] text-slate-500">Normal: {bm.normal_range}</p> : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {(overview.care_schedule || overview.wearables) ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {overview.care_schedule ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <CalendarClock className="h-4 w-4 text-claro-blue" aria-hidden />
                      Visits &amp; Vaccines
                    </p>
                    {overview.care_schedule.due_or_overdue_count > 0 ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {overview.care_schedule.due_or_overdue_count} due
                      </span>
                    ) : null}
                  </div>
                  {overview.care_schedule.appointments[0] ? (
                    <div className="mt-2.5 rounded-xl bg-blue-50/60 px-3 py-2 text-xs">
                      <p className="font-semibold text-slate-900">
                        {overview.care_schedule.appointments[0].title}
                      </p>
                      <p className="mt-0.5 text-slate-600">
                        {formatLocalDate(overview.care_schedule.appointments[0].appointment_at)}
                        {overview.care_schedule.appointments[0].doctor_name
                          ? ` · ${overview.care_schedule.appointments[0].doctor_name}`
                          : ""}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2.5 text-xs text-slate-500">No upcoming visits scheduled.</p>
                  )}
                  {overview.care_schedule.vaccinations.length > 0 ? (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                      <Syringe className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                      {overview.care_schedule.vaccinations.length} vaccine record(s) tracked
                    </p>
                  ) : null}
                </section>
              ) : null}

              {overview.wearables ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <Watch className="h-4 w-4 text-claro-mint" aria-hidden />
                    7-Day Activity &amp; Sleep
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] text-slate-500">Avg steps</p>
                      <p className="text-sm font-bold text-slate-900">
                        {overview.wearables.weekly_averages?.avg_steps != null
                          ? overview.wearables.weekly_averages.avg_steps.toLocaleString()
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] text-slate-500">Avg sleep</p>
                      <p className="text-sm font-bold text-slate-900">
                        {overview.wearables.weekly_averages?.avg_sleep_hours != null
                          ? `${overview.wearables.weekly_averages.avg_sleep_hours}h`
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] text-slate-500">Resting HR</p>
                      <p className="text-sm font-bold text-slate-900">
                        {overview.wearables.weekly_averages?.avg_resting_heart_rate != null
                          ? `${overview.wearables.weekly_averages.avg_resting_heart_rate} bpm`
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2">
                      <p className="text-[10px] text-slate-500">Avg SpO₂</p>
                      <p className="text-sm font-bold text-slate-900">
                        {overview.wearables.weekly_averages?.avg_spo2_percent != null
                          ? `${overview.wearables.weekly_averages.avg_spo2_percent}%`
                          : "—"}
                      </p>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {hiddenPerms.length > 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              Not shared by {firstName}: {hiddenPerms.map((p) => ALL_PERM_LABELS[p]).join(", ")}.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: ALL RECORDS (Clean Stacked Accordions — Zero 3rd Row of Tabs!) */}
      {tab === "records" ? (
        <div className="space-y-3">
          {/* 1. Lab Reports & Biomarkers */}
          {overview.reports ? (
            <AccordionCard
              icon={<FileHeart className="h-4 w-4 text-claro-mint" aria-hidden />}
              title="Lab Reports & Biomarkers"
              count={activeReports.length}
              open={openSection === "reports"}
              onToggle={() => setOpenSection(openSection === "reports" ? "" : "reports")}
            >
              <div className="space-y-4">
                {activeReports.map((report) => (
                  <div key={report.id} className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{report.document_title}</p>
                        <p className="text-xs text-slate-500">{report.source_date ? formatLocalDate(report.source_date) : "Current"}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {report.document_id ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                id: report.document_id!,
                                title: report.document_title,
                                filename: report.original_filename,
                                contentType: report.content_type
                              })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3" aria-hidden />
                            View original
                          </button>
                        ) : null}
                        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1", statusPill(report.health_status))}>
                          {report.health_score !== null ? `${report.health_score}/100` : report.health_status.replaceAll("_", " ")}
                        </span>
                      </div>
                    </div>
                    {report.overall_summary ? <p className="text-xs leading-5 text-slate-700">{report.overall_summary}</p> : null}
                    {report.biomarkers && report.biomarkers.length > 0 ? (
                      <div className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Marker</th>
                              <th className="px-3 py-2">Value</th>
                              <th className="px-3 py-2">Range</th>
                              <th className="px-3 py-2">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {report.biomarkers.map((bm, i) => (
                              <tr key={i}>
                                <td className="px-3 py-2 font-medium text-slate-900">{bm.name}</td>
                                <td className="px-3 py-2 font-semibold">{bm.value} {bm.unit}</td>
                                <td className="px-3 py-2 text-slate-500">{bm.normal_range || "—"}</td>
                                <td className="px-3 py-2">
                                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1", statusPill(bm.status))}>
                                    {bm.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                    {(report.food_guidance?.length || report.lifestyle_guidance?.length) ? (
                      <div className="grid gap-2 md:grid-cols-2">
                        {report.food_guidance?.length ? (
                          <div className="rounded-xl bg-emerald-50/60 p-3 text-xs">
                            <p className="font-semibold text-emerald-900">Food guidance</p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                              {report.food_guidance.map((g, i) => <li key={i}>{g}</li>)}
                            </ul>
                          </div>
                        ) : null}
                        {report.lifestyle_guidance?.length ? (
                          <div className="rounded-xl bg-white p-3 text-xs">
                            <p className="font-semibold text-slate-900">Lifestyle guidance</p>
                            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-700">
                              {report.lifestyle_guidance.map((g, i) => <li key={i}>{g}</li>)}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {report.doctor_prompts?.length ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50/60 p-3 text-xs">
                        <span className="font-semibold text-claro-blue">{report.doctor_prompts.length} suggested doctor question(s)</span>
                        <CopyQuestionsButton questions={report.doctor_prompts} />
                      </div>
                    ) : null}
                  </div>
                ))}
                {!activeReports.length ? <p className="text-xs text-slate-500">No current lab reports shared.</p> : null}
                {overview.reports.archived.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    Archived reports ({overview.reports.archived.length}):{" "}
                    {overview.reports.archived.map((r) => r.document_title).join(", ")}
                  </p>
                ) : null}
              </div>
            </AccordionCard>
          ) : null}

          {/* 2. Medicines & Side Effects */}
          {overview.medications ? (
            <AccordionCard
              icon={<Pill className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Medicines & Safety"
              count={activeMeds.length}
              open={openSection === "medicines"}
              onToggle={() => setOpenSection(openSection === "medicines" ? "" : "medicines")}
            >
              <div className="space-y-3">
                {overview.medications.mismatch_flags.map((flag) => (
                  <p key={flag} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {humanizeFlag(flag)}
                  </p>
                ))}
                {overview.medications.warnings.map((w, i) => (
                  <div key={i} className={cn("rounded-xl border px-3 py-2 text-xs", w.severity === "critical" || w.severity === "high" ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
                    <strong className="uppercase">{w.severity}:</strong> {w.title} — {w.message}
                  </div>
                ))}
                {activeMeds.map((m) => (
                  <div key={m.id} className="rounded-2xl bg-slate-50 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {m.brand_name} <span className="font-normal text-slate-500">{m.strength}</span>
                      </p>
                      <div className="flex items-center gap-1.5">
                        {m.document_id ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                id: m.document_id!,
                                title: `${m.brand_name} Prescription`,
                                filename: m.original_filename,
                                contentType: m.content_type
                              })
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3 w-3" aria-hidden />
                            View Rx
                          </button>
                        ) : null}
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                          {[m.dosage, m.frequency].filter(Boolean).join(" · ") || "Active"}
                        </span>
                      </div>
                    </div>
                    {m.usage_guidance ? <p className="mt-1 text-slate-700">{m.usage_guidance}</p> : null}
                    {m.side_effects?.length ? (
                      <p className="mt-1 text-slate-500"><strong>Side effects:</strong> {m.side_effects.join(", ")}</p>
                    ) : null}
                  </div>
                ))}
                {pastMeds.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    Past / stopped / expired: {pastMeds.map((m) => `${m.brand_name} (${m.user_status.replaceAll("_", " ")})`).join(" · ")}
                  </p>
                ) : null}
              </div>
            </AccordionCard>
          ) : null}

          {/* 3. Trends */}
          {overview.trends ? (
            <AccordionCard
              icon={<TrendingUp className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Health Trends"
              count={overview.trends.length}
              open={openSection === "trends"}
              onToggle={() => setOpenSection(openSection === "trends" ? "" : "trends")}
            >
              <div className="grid gap-2.5 sm:grid-cols-2">
                {overview.trends.map((t, i) => (
                  <div key={i} className="rounded-2xl bg-slate-50 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900">{t.biomarker}</p>
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ring-1", statusPill(t.label))}>
                        {t.label.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-lg font-bold text-slate-900">
                      {t.latest_value} <span className="text-xs font-normal text-slate-500">{t.unit}</span>
                    </p>
                    {t.risk_awareness?.[0] ? <p className="mt-1 text-slate-600">{t.risk_awareness[0]}</p> : null}
                  </div>
                ))}
              </div>
            </AccordionCard>
          ) : null}

          {/* 4. Daily Check-Ins, Symptoms & Plans */}
          {(overview.symptoms || overview.journal || overview.weekly_progress || overview.lifestyle_plans) ? (
            <AccordionCard
              icon={<Activity className="h-4 w-4 text-emerald-600" aria-hidden />}
              title="Daily Health, Symptoms & Plans"
              open={openSection === "daily"}
              onToggle={() => setOpenSection(openSection === "daily" ? "" : "daily")}
            >
              <div className="space-y-3 text-xs">
                {overview.weekly_progress ? (
                  <div className="flex flex-wrap gap-1.5">
                    {overview.weekly_progress.improved.map((i) => (
                      <span key={i.metric} className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                        ↑ {i.metric}: {i.current}{i.unit}
                      </span>
                    ))}
                    {overview.weekly_progress.needs_attention.map((i) => (
                      <span key={i.metric} className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
                        Watch {i.metric}: {i.current}{i.unit}
                      </span>
                    ))}
                  </div>
                ) : null}
                {overview.symptoms?.map((s) => (
                  <div key={s.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                    <span><strong>{s.symptom}</strong> · {s.ended_at ? "Resolved" : "Ongoing"}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1", statusPill(s.severity))}>{s.severity}</span>
                  </div>
                ))}
                {overview.journal?.slice(0, 4).map((e, i) => (
                  <div key={i} className="rounded-xl bg-slate-50 px-3 py-2">
                    <p className="font-semibold text-slate-900">
                      <BookOpen className="mr-1 inline h-3.5 w-3.5 text-claro-blue" aria-hidden />
                      {e.title || formatLocalDate(e.entry_date)}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      {[formatLocalDate(e.entry_date), e.mood !== null ? `Mood ${e.mood}/10` : null, e.sleep_hours ? `${e.sleep_hours}h` : null, e.systolic_bp && e.diastolic_bp ? `BP ${e.systolic_bp}/${e.diastolic_bp}` : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                ))}
                {overview.lifestyle_plans?.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-100 bg-white p-3">
                    <p className="font-semibold text-slate-900">
                      <Utensils className="mr-1 inline h-3.5 w-3.5 text-claro-mint" aria-hidden />
                      {p.title}
                    </p>
                    <p className="mt-0.5 text-slate-600">{p.summary}</p>
                  </div>
                ))}
              </div>
            </AccordionCard>
          ) : null}

          {/* 5. Doctor Summary & Emergency Call Card */}
          {(overview.doctor_summary || emergencyData) ? (
            <AccordionCard
              icon={<Stethoscope className="h-4 w-4 text-rose-600" aria-hidden />}
              title="Doctor Summary & Emergency Contacts"
              open={openSection === "doctor"}
              onToggle={() => setOpenSection(openSection === "doctor" ? "" : "doctor")}
            >
              <div className="space-y-4">
                {overview.doctor_summary ? (
                  <div className="space-y-2 rounded-2xl bg-blue-50/50 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{overview.doctor_summary.title}</p>
                      <div className="flex gap-2 print:hidden">
                        {overview.doctor_summary.narrative?.executive_brief ? (
                          <ReadAloudButton text={overview.doctor_summary.narrative.executive_brief} />
                        ) : null}
                        <CopyQuestionsButton questions={overview.doctor_summary.questions_for_doctor} />
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden />
                          Print
                        </button>
                      </div>
                    </div>
                    {overview.doctor_summary.narrative?.executive_brief ? (
                      <p className="text-sm leading-6 text-slate-700">{overview.doctor_summary.narrative.executive_brief}</p>
                    ) : null}
                  </div>
                ) : null}

                {emergencyData?.emergency_contacts?.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {emergencyData.emergency_contacts.map((c, i) => (
                      <div key={i} className="flex items-center justify-between rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs">
                        <div>
                          <p className="font-semibold text-slate-900">{c.name}</p>
                          <p className="text-slate-500">{[c.relation, c.phone].filter(Boolean).join(" · ")}</p>
                        </div>
                        {c.phone ? (
                          <a href={`tel:${c.phone}`} className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                            <Phone className="h-3.5 w-3.5" aria-hidden />
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </AccordionCard>
          ) : null}
          {/* 6. Care Schedule & Wearables */}
          {(overview.care_schedule || overview.wearables) ? (
            <AccordionCard
              icon={<CalendarClock className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Appointments, Vaccines & Activity"
              open={openSection === "care"}
              onToggle={() => setOpenSection(openSection === "care" ? "" : "care")}
            >
              <div className="space-y-4 text-xs">
                {overview.care_schedule?.appointments?.length ? (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700">Upcoming appointments</p>
                    <div className="space-y-1.5">
                      {overview.care_schedule.appointments.map((a) => (
                        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                          <span className="font-semibold text-slate-900">{a.title}</span>
                          <span className="text-slate-500">
                            {formatLocalDate(a.appointment_at)}
                            {a.doctor_name ? ` · ${a.doctor_name}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {overview.care_schedule?.vaccinations?.length ? (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700">Vaccinations</p>
                    <div className="space-y-1.5">
                      {overview.care_schedule.vaccinations.map((v) => (
                        <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                          <span className="font-semibold text-slate-900">
                            {v.vaccine_name}
                            {v.dose_label ? ` (${v.dose_label})` : ""}
                          </span>
                          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ring-1", statusPill(v.status))}>
                            {v.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {overview.wearables?.recent_days?.length ? (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700">Recent wearable days</p>
                    <div className="space-y-1.5">
                      {overview.wearables.recent_days.slice(0, 5).map((d) => (
                        <div key={d.recorded_on} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                          <span className="font-semibold text-slate-900">{formatLocalDate(d.recorded_on)}</span>
                          <span className="text-slate-600">
                            {[
                              d.steps != null ? `${d.steps.toLocaleString()} steps` : null,
                              d.sleep_hours ? `${d.sleep_hours}h sleep` : null,
                              d.resting_heart_rate != null ? `${d.resting_heart_rate} bpm` : null,
                              d.spo2_percent ? `${d.spo2_percent}% SpO₂` : null
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </AccordionCard>
          ) : null}
        </div>
      ) : null}

      <DocumentPreviewDrawer
        open={Boolean(previewDoc)}
        documentId={previewDoc?.id ?? null}
        title={previewDoc?.title ?? "Document"}
        filename={previewDoc?.filename}
        contentType={previewDoc?.contentType}
        token={token}
        previewUrlOverride={
          previewDoc
            ? `${API_URL}/family-care/shared-with-me/${membershipId}/documents/${previewDoc.id}/preview/`
            : null
        }
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}

function AccordionCard({
  icon,
  title,
  count,
  open,
  onToggle,
  children
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <article className="rounded-3xl border border-slate-200/80 bg-white shadow-sm">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="flex items-center gap-2.5 text-sm font-semibold text-slate-900">
          {icon}
          <span>{title}</span>
          {typeof count === "number" ? (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {count}
            </span>
          ) : null}
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
        )}
      </button>
      {open ? <div className="border-t border-slate-100 px-5 py-4">{children}</div> : null}
    </article>
  );
}
