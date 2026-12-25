"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  CheckCircle2,
  FileText,
  HeartPulse,
  LineChart,
  Loader2,
  Pill,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  UserRound
} from "lucide-react";
import { ReadAloudButton, formatLocalDate } from "@/components/analysis-helpers";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { apiGet, apiJson } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type HubAlert = {
  kind: string;
  title: string;
  summary: string;
  severity: string;
  priority?: number;
};

type TimelineItem = {
  id: number;
  event_type: string;
  title: string;
  summary: string;
  event_date: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
};

type Reminder = {
  id: number;
  medicine: string;
  dosage: string;
  frequency: string;
  timing: string[];
  reminder_status: string;
};

type Dashboard = {
  profile: {
    exists: boolean;
    completion_percentage: number;
    allergy_count?: number;
    condition_count?: number;
    privacy_consent?: boolean;
  };
  health_score: number | null;
  health_status: string;
  latest_report: {
    id?: number;
    document_id?: number;
    document_title?: string;
    health_score?: number;
    health_status?: string;
    key_findings?: string[];
  };
  latest_prescription: {
    id?: number;
    document_id?: number;
    document_title?: string;
    medication_count?: number;
    warning_count?: number;
    is_expired?: boolean;
  };
  trend_alerts: Array<{
    id?: number;
    biomarker?: string;
    label?: string;
    latest_value?: number;
    unit?: string;
  }>;
  upcoming_reminders: Reminder[];
  alerts: HubAlert[];
  timeline: TimelineItem[];
  empty_states: Record<string, string>;
};

type AssistantMessage = {
  id: number;
  role: string;
  content: string;
  safety_flags: string[];
  cited_context: Record<string, number>;
};

type Conversation = {
  id: number;
  title: string;
  context_snapshot: AssistantContext;
  model_name: string;
  prompt_version: string;
  safety_review_required: boolean;
  safety_review_notes: string[];
  messages: AssistantMessage[];
};

type AssistantContext = {
  recent_reports?: unknown[];
  biomarker_trends?: unknown[];
  current_medicines?: unknown[];
  prescription_warnings?: unknown[];
  allergies?: unknown[];
  symptoms_and_journal?: {
    recent_symptoms?: unknown[];
    recent_journal?: unknown[];
  };
};

type HubTab = "today" | "assistant";

const STARTER_PROMPTS = [
  "What should I ask my doctor at my next visit?",
  "Do any of my medicines clash with my allergies?",
  "Summarize my latest lab results in simple words"
];

export default function HubPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn, user } = useSession();
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<HubTab>("today");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [context, setContext] = useState<AssistantContext | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [promptInput, setPromptInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    loadHub(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  useEffect(() => {
    if (activeTab === "assistant") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [conversation?.messages.length, activeTab, sending]);

  async function loadHub(isInitial = false) {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setErrorMsg("");

    try {
      const [dashboardData, contextData] = await Promise.all([
        apiGet<Dashboard>("/health-hub/dashboard/", token),
        apiGet<AssistantContext>("/health-hub/memory-context/", token)
      ]);
      setDashboard(dashboardData);
      setContext(contextData);
    } catch {
      setErrorMsg("Could not load your Health Hub. Please refresh and try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  async function sendAssistantMessage(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;
    setActiveTab("assistant");
    setSending(true);
    setErrorMsg("");
    setPromptInput("");

    try {
      const nextConversation = await apiJson<Conversation>("/health-hub/assistant/turns/", {
        method: "POST",
        token,
        body: {
          message: trimmed,
          ...(conversation ? { conversation_id: conversation.id } : {})
        }
      });
      setConversation(nextConversation);
      setContext(nextConversation.context_snapshot);
    } catch {
      setErrorMsg("Assistant could not respond right now. Please try again.");
      setPromptInput(trimmed);
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendAssistantMessage(promptInput);
  }

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    const prefix = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const name = user?.username ? `, ${user.username}` : "";
    return `${prefix}${name}`;
  }, [user?.username]);

  const urgentAlert = useMemo(
    () =>
      (dashboard?.alerts ?? []).find((a) => a.severity === "critical" || a.severity === "high") ??
      null,
    [dashboard?.alerts]
  );

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your Health Hub" />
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

  const latestReport = dashboard?.latest_report;
  const latestRx = dashboard?.latest_prescription;
  const alerts = dashboard?.alerts ?? [];
  const reminders = dashboard?.upcoming_reminders ?? [];
  const timeline = dashboard?.timeline ?? [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Warm Greeting Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Health Hub</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            {greeting}
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Your private overview of lab reports, medicines, trends, and alerts — all in one calm place.
          </p>
        </div>

        <button
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          type="button"
          disabled={refreshing}
          onClick={() => loadHub(false)}
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          Refresh
        </button>
      </div>

      {/* Quick Action Pills */}
      <div className="mt-5 flex flex-wrap gap-2">
        <QuickAction icon={Upload} label="Upload Report" onClick={() => router.push("/reports")} primary />
        <QuickAction icon={Pill} label="Check Prescription" onClick={() => router.push("/prescriptions")} />
        <QuickAction icon={LineChart} label="View Trends" onClick={() => router.push("/trends")} />
        <QuickAction icon={UserRound} label="Edit Profile" onClick={() => router.push("/profile")} />
      </div>

      {errorMsg ? (
        <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {errorMsg}
        </div>
      ) : null}

      {/* Top Urgent Alert Strip */}
      {urgentAlert ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-900">
          <span className="flex items-start gap-2.5 font-medium">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-claro-critical" aria-hidden />
            <span>
              <strong>{urgentAlert.title}:</strong> {urgentAlert.summary}
            </span>
          </span>
          <button
            className="shrink-0 font-semibold underline"
            type="button"
            onClick={() =>
              router.push(
                urgentAlert.kind === "prescription_warning"
                  ? latestRx?.document_id
                    ? `/prescriptions?document=${latestRx.document_id}`
                    : "/prescriptions"
                  : "/trends"
              )
            }
          >
            Review →
          </button>
        </div>
      ) : null}

      {/* Calm 2-Tab Bar */}
      <nav className="mt-7 flex gap-6 border-b border-slate-200 px-1" aria-label="Hub views">
        <button
          type="button"
          onClick={() => setActiveTab("today")}
          className={cn(
            "border-b-2 pb-3 text-sm font-semibold transition",
            activeTab === "today"
              ? "border-claro-blue text-claro-blue"
              : "border-transparent text-slate-500 hover:text-claro-ink"
          )}
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("assistant")}
          className={cn(
            "inline-flex items-center gap-1.5 border-b-2 pb-3 text-sm font-semibold transition",
            activeTab === "assistant"
              ? "border-claro-blue text-claro-blue"
              : "border-transparent text-slate-500 hover:text-claro-ink"
          )}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Ask Assistant
        </button>
      </nav>

      {/* ---------- TAB 1: TODAY ---------- */}
      {activeTab === "today" ? (
        <div className="mt-6 space-y-6">
          {/* Warm Overview Hero Card */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-5">
                <ScoreRing score={dashboard?.health_score ?? null} status={dashboard?.health_status ?? "unknown"} />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Current Health Snapshot
                  </p>
                  <h2 className="mt-1 text-xl font-semibold text-claro-ink">
                    {dashboard?.health_score === null
                      ? "Upload a report to get your score"
                      : dashboard?.health_status === "critical"
                        ? "A few items need prompt review"
                        : dashboard?.health_status === "needs_attention"
                          ? "Steady overall, with items to watch"
                          : "Looking reassuring overall"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Remembering {dashboard?.profile.allergy_count ?? 0} allerg{(dashboard?.profile.allergy_count ?? 0) === 1 ? "y" : "ies"} ·{" "}
                    {dashboard?.profile.condition_count ?? 0} condition{(dashboard?.profile.condition_count ?? 0) === 1 ? "" : "s"} ·{" "}
                    {context?.recent_reports?.length ?? 0} report{(context?.recent_reports?.length ?? 0) === 1 ? "" : "s"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 sm:gap-4">
                <MiniStat
                  label="Profile"
                  value={`${dashboard?.profile.completion_percentage ?? 0}%`}
                  onClick={() => router.push("/profile")}
                />
                <MiniStat
                  label="Reminders"
                  value={String(reminders.length)}
                  onClick={() => router.push("/prescriptions")}
                />
                <MiniStat
                  label="Alerts"
                  value={String(alerts.length)}
                  tone={alerts.length ? "attention" : "success"}
                  onClick={() => {
                    document.getElementById("hub-alerts")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                />
              </div>
            </div>

            {/* Inline Ask Bar */}
            <form className="mt-6 border-t border-slate-100 pt-5" onSubmit={handleFormSubmit}>
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 pl-4 transition focus-within:border-claro-blue focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                <Bot className="h-4 w-4 shrink-0 text-claro-blue" aria-hidden />
                <input
                  className="min-w-0 flex-1 bg-transparent py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  placeholder="Ask MedClaro anything about your reports, medicines, or allergies..."
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                />
                <button
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  type="submit"
                  disabled={!promptInput.trim() || sending}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden />
                  Ask
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendAssistantMessage(q)}
                    className="rounded-full bg-blue-50/70 px-3 py-1 text-xs font-medium text-claro-blue transition hover:bg-blue-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </form>
          </section>

          {/* 3 Clickable Snapshot Cards */}
          <div className="grid gap-4 sm:grid-cols-3">
            <SnapshotCard
              icon={<FileText className="h-5 w-5 text-claro-blue" aria-hidden />}
              iconBg="bg-blue-50"
              label="Latest report"
              value={latestReport?.health_score !== undefined ? `Score ${latestReport.health_score}` : "No report yet"}
              detail={latestReport?.document_title || "Upload a lab report to analyze"}
              onClick={() =>
                router.push(
                  latestReport?.document_id ? `/reports?document=${latestReport.document_id}` : "/reports"
                )
              }
            />
            <SnapshotCard
              icon={<Pill className="h-5 w-5 text-teal-700" aria-hidden />}
              iconBg="bg-teal-50"
              label="Latest prescription"
              value={latestRx?.medication_count !== undefined ? `${latestRx.medication_count} medicines` : "None yet"}
              detail={latestRx?.document_title || "Upload a prescription to check safety"}
              onClick={() =>
                router.push(
                  latestRx?.document_id ? `/prescriptions?document=${latestRx.document_id}` : "/prescriptions"
                )
              }
            />
            <SnapshotCard
              icon={<LineChart className="h-5 w-5 text-amber-700" aria-hidden />}
              iconBg="bg-amber-50"
              label="Trend watch"
              value={`${dashboard?.trend_alerts.length ?? 0} to watch`}
              detail={
                dashboard?.trend_alerts[0]?.biomarker
                  ? `Top: ${dashboard.trend_alerts[0].biomarker}`
                  : "Track changes across lab reports"
              }
              onClick={() => router.push("/trends")}
            />
          </div>

          {/* Alerts + Reminders side-by-side */}
          <div className="grid gap-5 lg:grid-cols-2" id="hub-alerts">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-claro-amber" aria-hidden />
                  <h2 className="text-base font-semibold text-claro-ink">Ranked alerts</h2>
                </div>
                {alerts.length > 0 ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    {alerts.length}
                  </span>
                ) : null}
              </div>

              <div className="mt-4 space-y-3">
                {alerts.length ? (
                  alerts.map((alert, idx) => (
                    <div
                      key={`${alert.kind}-${idx}`}
                      className={cn(
                        "rounded-xl border p-3.5 text-sm",
                        alert.severity === "critical"
                          ? "border-red-200 bg-red-50/70"
                          : alert.severity === "high" || alert.severity === "worsening"
                            ? "border-rose-200 bg-rose-50/50"
                            : "border-slate-200 bg-slate-50/60"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-claro-ink">{alert.title}</p>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-600">
                          {alert.severity.replaceAll("_", " ")}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-slate-600">{alert.summary}</p>
                    </div>
                  ))
                ) : (
                  <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 p-4 text-sm text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                    <span>All clear — no urgent medication or trend alerts right now.</span>
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-claro-blue" aria-hidden />
                  <h2 className="text-base font-semibold text-claro-ink">Medicine schedule</h2>
                </div>
                <button
                  className="text-xs font-semibold text-claro-blue hover:underline"
                  type="button"
                  onClick={() => router.push("/prescriptions")}
                >
                  Open all →
                </button>
              </div>

              <div className="mt-4 space-y-2.5">
                {reminders.length ? (
                  reminders.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-slate-50/80 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-claro-ink">{item.medicine}</p>
                        <p className="truncate text-xs text-slate-500">
                          {item.dosage} · {item.frequency}
                        </p>
                      </div>
                      {item.timing.length ? (
                        <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium capitalize text-slate-600 ring-1 ring-slate-200">
                          {item.timing.join(", ").replaceAll("_", " ")}
                        </span>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-500">
                    Analyze a prescription to see your medicine schedule here.
                  </p>
                )}
              </div>
            </section>
          </div>

          {/* Recent Activity Preview */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-claro-blue" aria-hidden />
                <h2 className="text-base font-semibold text-claro-ink">Recent activity</h2>
              </div>
              <button
                className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue hover:underline"
                type="button"
                onClick={() => router.push("/trends")}
              >
                Full timeline <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>

            {timeline.length ? (
              <div className="mt-4 divide-y divide-slate-100">
                {timeline.map((item) => {
                  const docId = item.metadata?.document_id;
                  const target =
                    item.event_type === "report"
                      ? docId
                        ? `/reports?document=${docId}`
                        : "/reports"
                      : item.event_type === "prescription"
                        ? docId
                          ? `/prescriptions?document=${docId}`
                          : "/prescriptions"
                        : null;
                  const Icon = item.event_type === "prescription" ? Pill : item.event_type === "report" ? FileText : Activity;
                  const iconBg =
                    item.event_type === "prescription"
                      ? "bg-teal-50 text-teal-700"
                      : item.event_type === "report"
                        ? "bg-blue-50 text-claro-blue"
                        : "bg-amber-50 text-amber-700";

                  return (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", iconBg)}>
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-claro-ink">{item.title}</p>
                          <p className="truncate text-xs text-slate-500">
                            {formatLocalDate(item.event_date)} · {item.summary}
                          </p>
                        </div>
                      </div>
                      {target ? (
                        <button
                          className="shrink-0 text-xs font-semibold text-claro-blue hover:underline"
                          type="button"
                          onClick={() => router.push(target)}
                        >
                          Open →
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4">
                <EmptyState
                  title="No activity yet"
                  message="Upload a lab report or prescription to start building your health timeline."
                />
              </div>
            )}
          </section>
        </div>
      ) : (
        /* ---------- TAB 2: FOCUSED AI ASSISTANT ---------- */
        <div className="mx-auto mt-6 max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600 shadow-sm">
            <span className="flex flex-wrap items-center gap-2">
              <HeartPulse className="h-4 w-4 text-claro-mint" aria-hidden />
              <span>
                Using <strong>{context?.recent_reports?.length ?? 0}</strong> reports ·{" "}
                <strong>{context?.current_medicines?.length ?? 0}</strong> medicines ·{" "}
                <strong>{context?.allergies?.length ?? 0}</strong> allergies ·{" "}
                <strong>{context?.biomarker_trends?.length ?? 0}</strong> trends
              </span>
            </span>
            {conversation ? (
              <button
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-200"
                type="button"
                onClick={() => {
                  setConversation(null);
                  setErrorMsg("");
                }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                New chat
              </button>
            ) : null}
          </div>

          <section className="flex min-h-[420px] flex-col rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex-1 space-y-4 overflow-y-auto pr-1">
              {!conversation?.messages.length ? (
                <div className="py-10 text-center">
                  <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                    <Sparkles className="h-6 w-6" aria-hidden />
                  </span>
                  <h2 className="mt-4 text-lg font-semibold text-claro-ink">
                    Ask anything about your health records
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
                    Answers are grounded in your saved reports, medicines, allergies, and trends — educational only, not a diagnosis.
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    {STARTER_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => sendAssistantMessage(q)}
                        className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-claro-blue"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                conversation.messages.map((item) => {
                  const isUser = item.role === "user";
                  return (
                    <div
                      key={item.id}
                      className={cn("flex", isUser ? "justify-end" : "justify-start")}
                    >
                      <article
                        className={cn(
                          "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6 whitespace-pre-line",
                          isUser
                            ? "bg-claro-blue text-white"
                            : "border border-slate-200/80 bg-slate-50 text-slate-800"
                        )}
                      >
                        <p>{item.content}</p>
                        {!isUser ? (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
                            <ReadAloudButton text={item.content} label="Listen" />
                            {item.safety_flags.length ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                Sensitive topic guidance
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    </div>
                  );
                })
              )}

              {sending ? (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                    <Loader2 className="h-4 w-4 animate-spin text-claro-blue" aria-hidden />
                    Thinking through your records...
                  </div>
                </div>
              ) : null}
              <div ref={chatEndRef} />
            </div>

            {conversation?.safety_review_required ? (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <strong>Care note:</strong> {conversation.safety_review_notes.join(" ")}
              </div>
            ) : null}

            <form className="mt-4 border-t border-slate-100 pt-4" onSubmit={handleFormSubmit}>
              <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 pl-4 focus-within:border-claro-blue focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                <textarea
                  className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  placeholder="Ask a follow-up question..."
                  rows={1}
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      sendAssistantMessage(promptInput);
                    }
                  }}
                />
                <button
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                  type="submit"
                  disabled={!promptInput.trim() || sending}
                >
                  <Send className="h-4 w-4" aria-hidden />
                  Send
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] text-slate-400">
                Educational support only — not a diagnosis or substitute for qualified medical care.
              </p>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function QuickAction({
  icon: Icon,
  label,
  onClick,
  primary
}: {
  icon: typeof Upload;
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition",
        primary
          ? "bg-claro-blue text-white shadow-sm hover:bg-blue-700"
          : "border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50"
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

function ScoreRing({ score, status }: { score: number | null; status: string }) {
  const r = 28;
  const c = 2 * Math.PI * r;
  const clamped = score === null ? 0 : Math.max(0, Math.min(score, 100));
  const color =
    score === null
      ? "#cbd5e1"
      : status === "critical" || clamped < 50
        ? "#e11d48"
        : status === "needs_attention" || clamped < 80
          ? "#d97706"
          : "#059669";

  return (
    <div className="relative grid h-20 w-20 shrink-0 place-items-center" role="img" aria-label={score === null ? "No wellness score yet" : `Wellness score ${score} out of 100`}>
      <svg className="absolute inset-0 h-20 w-20 -rotate-90" viewBox="0 0 70 70">
        <circle cx="35" cy="35" fill="none" r={r} stroke="#edf2f7" strokeWidth="6" />
        <circle
          cx="35"
          cy="35"
          fill="none"
          r={r}
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
          strokeLinecap="round"
          strokeWidth="6"
        />
      </svg>
      <span className="text-xl font-semibold text-claro-ink">{score ?? "—"}</span>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone,
  onClick
}: {
  label: string;
  value: string;
  tone?: "attention" | "success";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl bg-slate-50 px-4 py-3 text-left transition hover:bg-blue-50"
    >
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-lg font-semibold",
          tone === "attention" ? "text-amber-700" : tone === "success" ? "text-emerald-700" : "text-claro-ink"
        )}
      >
        {value}
      </p>
    </button>
  );
}

function SnapshotCard({
  icon,
  iconBg,
  label,
  value,
  detail,
  onClick
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <span className={cn("grid h-10 w-10 place-items-center rounded-xl", iconBg)}>{icon}</span>
        <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-claro-blue" aria-hidden />
      </div>
      <div className="mt-4">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-0.5 text-lg font-semibold text-claro-ink">{value}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{detail}</p>
      </div>
    </button>
  );
}
