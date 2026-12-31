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
  Check,
  CheckCircle2,
  Copy,
  FileText,
  LineChart,
  Loader2,
  Pill,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Upload
} from "lucide-react";
import { ReadAloudButton, formatLocalDate } from "@/components/analysis-helpers";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { apiGet, apiJson } from "@/lib/api";
import { getUserFirstName, useSession } from "@/lib/session";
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
  care_overview?: {
    due_vaccines?: Array<{ id: number; vaccine_name: string; next_due_on: string | null; is_overdue: boolean }>;
    upcoming_appointments?: Array<{ id: number; title: string; doctor_name: string; appointment_at: string }>;
    insurance_count?: number;
    wearable_avg_steps?: number | null;
    recommended_education?: Array<{ id: number; title: string; content_type: string; reading_minutes: number; reason: string }>;
  };
  family_updates?: Array<{
    kind: string;
    title: string;
    summary: string;
    created_at: string;
  }>;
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
type SidePanelTab = "schedule" | "activity";

const STARTER_PROMPTS = [
  "What should I ask my doctor?",
  "Any allergy clashes with my medicines?",
  "Summarize my latest lab results"
];

export default function HubPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn, user } = useSession();
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<HubTab>("today");
  const [sidePanelTab, setSidePanelTab] = useState<SidePanelTab>("schedule");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [context, setContext] = useState<AssistantContext | null>(null);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [pendingUserMsg, setPendingUserMsg] = useState<string | null>(null);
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
  }, [conversation?.messages.length, pendingUserMsg, activeTab, sending]);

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
    setPendingUserMsg(trimmed);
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
      setPendingUserMsg(null);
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
    const firstName = getUserFirstName(user);
    return firstName ? `${prefix}, ${firstName}` : prefix;
  }, [user]);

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
    <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 lg:py-6">
      {/* Compact Top Header + Actions on ONE line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-claro-ink">
            {greeting}
          </h1>
          <p className="text-xs text-slate-500">
            Remembering {dashboard?.profile.allergy_count ?? 0} allerg{(dashboard?.profile.allergy_count ?? 0) === 1 ? "y" : "ies"} ·{" "}
            {dashboard?.profile.condition_count ?? 0} condition{(dashboard?.profile.condition_count ?? 0) === 1 ? "" : "s"} ·{" "}
            {context?.recent_reports?.length ?? 0} report{(context?.recent_reports?.length ?? 0) === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            type="button"
            onClick={() => router.push("/reports")}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden />
            Upload report
          </button>
          <button
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            type="button"
            onClick={() => router.push("/prescriptions")}
          >
            <Pill className="h-3.5 w-3.5" aria-hidden />
            Check Rx
          </button>
          <button
            className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
            type="button"
            disabled={refreshing}
            aria-label="Refresh hub"
            onClick={() => loadHub(false)}
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} aria-hidden />
          </button>
        </div>
      </div>

      {errorMsg ? (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-900">
          {errorMsg}
        </div>
      ) : null}

      {/* Compact Tabs */}
      <nav className="mt-4 flex items-center justify-between border-b border-slate-200" aria-label="Hub views">
        <div className="flex gap-6">
          <button
            type="button"
            onClick={() => setActiveTab("today")}
            className={cn(
              "border-b-2 pb-2.5 text-sm font-semibold transition",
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
              "inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-semibold transition",
              activeTab === "assistant"
                ? "border-claro-blue text-claro-blue"
                : "border-transparent text-slate-500 hover:text-claro-ink"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Ask Assistant
          </button>
        </div>

        {urgentAlert && activeTab === "today" ? (
          <button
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
            className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
            <span className="max-w-[200px] truncate">{urgentAlert.title}</span>
          </button>
        ) : null}
      </nav>

      {/* ---------- TAB 1: COMPACT SINGLE-SCREEN TODAY VIEW ---------- */}
      {activeTab === "today" ? (
        <div className="mt-5 space-y-4">
          {/* Sleek Hero Snapshot + Inline Ask */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-4">
                <ScoreRing score={dashboard?.health_score ?? null} status={dashboard?.health_status ?? "unknown"} />
                <div>
                  <h2 className="text-lg font-semibold text-claro-ink">
                    {dashboard?.health_score === null
                      ? "Upload a report to see your score"
                      : dashboard?.health_status === "critical"
                        ? "A few items need prompt review"
                        : dashboard?.health_status === "needs_attention"
                          ? "Steady overall, a few items to watch"
                          : "Looking reassuring overall"}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Ask a question below to get personalized guidance from your records.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <MiniStat label="Profile" value={`${dashboard?.profile.completion_percentage ?? 0}%`} onClick={() => router.push("/profile")} />
                <MiniStat label="Medicines" value={String(reminders.length)} onClick={() => router.push("/prescriptions")} />
                <MiniStat label="Alerts" value={String(alerts.length)} tone={alerts.length ? "attention" : "success"} onClick={() => setSidePanelTab("schedule")} />
              </div>
            </div>

            <form className="mt-4 border-t border-slate-100 pt-3.5" onSubmit={handleFormSubmit}>
              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1 pl-3.5 focus-within:border-claro-blue focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                <Bot className="h-4 w-4 shrink-0 text-claro-blue" aria-hidden />
                <input
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-slate-900 outline-none focus:outline-none focus-visible:outline-none placeholder:text-slate-400"
                  placeholder="Ask about your reports, medicines, allergies, or trends..."
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                />
                <button
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-claro-blue px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  type="submit"
                  disabled={!promptInput.trim() || sending}
                >
                  <Send className="h-3 w-3" aria-hidden />
                  Ask
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {STARTER_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendAssistantMessage(q)}
                    className="rounded-full bg-blue-50/70 px-3 py-1 text-[11px] font-medium text-claro-blue transition hover:bg-blue-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </form>
          </section>

          {/* Compact 3-Card Snapshot Strip */}
          <div className="grid gap-3 sm:grid-cols-3">
            <SnapshotCard
              icon={<FileText className="h-4 w-4 text-claro-blue" aria-hidden />}
              iconBg="bg-blue-50"
              label="Latest report"
              value={latestReport?.health_score !== undefined ? `Score ${latestReport.health_score}` : "None yet"}
              detail={latestReport?.document_title || "Upload a lab report"}
              onClick={() =>
                router.push(
                  latestReport?.document_id ? `/reports?document=${latestReport.document_id}` : "/reports"
                )
              }
            />
            <SnapshotCard
              icon={<Pill className="h-4 w-4 text-teal-700" aria-hidden />}
              iconBg="bg-teal-50"
              label="Latest Rx"
              value={latestRx?.medication_count !== undefined ? `${latestRx.medication_count} medicines` : "None yet"}
              detail={latestRx?.document_title || "Upload a prescription"}
              onClick={() =>
                router.push(
                  latestRx?.document_id ? `/prescriptions?document=${latestRx.document_id}` : "/prescriptions"
                )
              }
            />
            <SnapshotCard
              icon={<LineChart className="h-4 w-4 text-amber-700" aria-hidden />}
              iconBg="bg-amber-50"
              label="Trends"
              value={`${dashboard?.trend_alerts.length ?? 0} to watch`}
              detail={dashboard?.trend_alerts[0]?.biomarker || "View health changes"}
              onClick={() => router.push("/trends")}
            />
          </div>

          {/* Care Center & Preventive Snapshot */}
          {dashboard?.care_overview ? (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-claro-blue" aria-hidden />
                  <h2 className="text-sm font-semibold text-claro-ink">Preventive Care &amp; Upcoming</h2>
                </div>
                <button
                  type="button"
                  onClick={() => router.push("/care")}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue hover:underline"
                >
                  Open Care Center
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => router.push("/care?tab=appointments")}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-left transition hover:bg-blue-50/50"
                >
                  <p className="text-[11px] font-medium text-slate-500">Next appointment</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-claro-ink">
                    {dashboard.care_overview.upcoming_appointments?.[0]?.title ?? "None scheduled"}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/care?tab=vaccinations")}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-left transition hover:bg-emerald-50/50"
                >
                  <p className="text-[11px] font-medium text-slate-500">Vaccines due (30d)</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-claro-ink">
                    {dashboard.care_overview.due_vaccines?.length
                      ? `${dashboard.care_overview.due_vaccines.length} due (${dashboard.care_overview.due_vaccines[0].vaccine_name})`
                      : "Up to date"}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/care?tab=integrations")}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-left transition hover:bg-indigo-50/50"
                >
                  <p className="text-[11px] font-medium text-slate-500">Avg steps (7d)</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-claro-ink">
                    {dashboard.care_overview.wearable_avg_steps != null
                      ? dashboard.care_overview.wearable_avg_steps.toLocaleString()
                      : "Log or import CSV"}
                  </p>
                </button>
              </div>
              {dashboard.care_overview.recommended_education?.[0] ? (
                <button
                  type="button"
                  onClick={() => router.push("/care?tab=education")}
                  className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl bg-blue-50/60 px-3 py-2 text-left text-xs transition hover:bg-blue-100/70"
                >
                  <span className="truncate font-medium text-slate-700">
                    <strong className="text-claro-blue">For you:</strong>{" "}
                    {dashboard.care_overview.recommended_education[0].title}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-claro-blue">
                    {dashboard.care_overview.recommended_education[0].reading_minutes} min →
                  </span>
                </button>
              ) : null}
            </section>
          ) : null}

          {/* Single Compact Bento Row (Internal Scroll — Keeps Page Short!) */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Ranked Alerts */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-claro-amber" aria-hidden />
                  <h2 className="text-sm font-semibold text-claro-ink">Priority alerts</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  {alerts.length}
                </span>
              </div>

              <div className="mt-3 max-h-[210px] space-y-2 overflow-y-auto pr-1">
                {alerts.length ? (
                  alerts.map((alert, idx) => (
                    <div
                      key={`${alert.kind}-${idx}`}
                      className={cn(
                        "rounded-xl border px-3 py-2.5 text-xs",
                        alert.severity === "critical"
                          ? "border-red-200 bg-red-50/70"
                          : alert.severity === "high" || alert.severity === "worsening"
                            ? "border-rose-200 bg-rose-50/50"
                            : "border-slate-200 bg-slate-50/60"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate font-semibold text-claro-ink">{alert.title}</p>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600">
                          {alert.severity.replaceAll("_", " ")}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-slate-600">{alert.summary}</p>
                    </div>
                  ))
                ) : (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 p-3 text-xs text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                    <span>All clear — no urgent alerts right now.</span>
                  </div>
                )}
              </div>
            </section>

            {/* Merged Schedule | Activity Switcher */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setSidePanelTab("schedule")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition",
                      sidePanelTab === "schedule" ? "bg-white text-claro-ink shadow-sm" : "text-slate-500"
                    )}
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden />
                    Medicines
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidePanelTab("activity")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition",
                      sidePanelTab === "activity" ? "bg-white text-claro-ink shadow-sm" : "text-slate-500"
                    )}
                  >
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                    Recent
                  </button>
                </div>

                <button
                  className="text-xs font-semibold text-claro-blue hover:underline"
                  type="button"
                  onClick={() => router.push(sidePanelTab === "schedule" ? "/prescriptions" : "/trends")}
                >
                  See all →
                </button>
              </div>

              <div className="mt-3 max-h-[210px] space-y-2 overflow-y-auto pr-1">
                {sidePanelTab === "schedule" ? (
                  reminders.length ? (
                    reminders.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-claro-ink">{item.medicine}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {item.dosage} · {item.frequency}
                          </p>
                        </div>
                        {item.timing.length ? (
                          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600 ring-1 ring-slate-200">
                            {item.timing.join(", ").replaceAll("_", " ")}
                          </span>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      Analyze a prescription to see your medicine schedule.
                    </p>
                  )
                ) : timeline.length ? (
                  timeline.map((item) => {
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
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!target}
                        onClick={() => target && router.push(target)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-left transition hover:bg-blue-50/70 disabled:cursor-default"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-3.5 w-3.5 shrink-0 text-claro-blue" aria-hidden />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-claro-ink">{item.title}</p>
                            <p className="truncate text-[11px] text-slate-500">{formatLocalDate(item.event_date)}</p>
                          </div>
                        </div>
                        {target ? <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden /> : null}
                      </button>
                    );
                  })
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    No activity recorded yet.
                  </p>
                )}
              </div>
            </section>
          </div>

          {dashboard?.family_updates && dashboard.family_updates.length > 0 ? (
            <section className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-emerald-950">Family & Care Updates</p>
                <button
                  type="button"
                  onClick={() => router.push("/family")}
                  className="text-xs font-semibold text-emerald-800 hover:underline"
                >
                  Open Family Care →
                </button>
              </div>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {dashboard.family_updates.slice(0, 4).map((item, idx) => (
                  <button
                    key={`${item.kind}-${idx}`}
                    type="button"
                    onClick={() => router.push("/family")}
                    className="rounded-xl border border-emerald-100 bg-white px-3 py-2.5 text-left transition hover:border-emerald-300"
                  >
                    <p className="truncate text-xs font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-600">{item.summary}</p>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        /* ---------- TAB 2: VIEWPORT-LOCKED CLEAN ASSISTANT ---------- */
        <div className="mx-auto mt-4 flex h-[calc(100vh-220px)] min-h-[460px] max-w-3xl flex-col rounded-3xl border border-slate-200/80 bg-white shadow-sm">
          {/* Slim context bar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-600">
            <span>
              Reading <strong>{pluralize(context?.recent_reports?.length ?? 0, "report")}</strong> ·{" "}
              <strong>{pluralize(context?.current_medicines?.length ?? 0, "medicine")}</strong> ·{" "}
              <strong>{pluralize(context?.allergies?.length ?? 0, "allergy", "allergies")}</strong> ·{" "}
              <strong>{pluralize(context?.biomarker_trends?.length ?? 0, "trend")}</strong>
            </span>
            {conversation ? (
              <button
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-200"
                type="button"
                onClick={() => {
                  setConversation(null);
                  setPendingUserMsg(null);
                  setErrorMsg("");
                }}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                New chat
              </button>
            ) : null}
          </div>

          {/* Scrollable Messages */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {!conversation?.messages.length && !pendingUserMsg ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                  <Sparkles className="h-6 w-6" aria-hidden />
                </span>
                <h2 className="mt-3 text-lg font-semibold text-claro-ink">
                  Ask anything about your health records
                </h2>
                <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">
                  Clear, personalized explanations grounded in your saved reports, medicines, and allergies. Educational only — not a diagnosis.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendAssistantMessage(q)}
                      className="rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-claro-blue"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(conversation?.messages ?? []).map((item) =>
                  item.role === "user" ? (
                    <div className="flex justify-end" key={item.id}>
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-claro-blue px-4 py-2.5 text-sm leading-6 text-white">
                        {item.content}
                      </div>
                    </div>
                  ) : (
                    <AssistantReplyBubble key={item.id} message={item} />
                  )
                )}

                {pendingUserMsg ? (
                  <div className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-claro-blue px-4 py-2.5 text-sm leading-6 text-white opacity-90">
                      {pendingUserMsg}
                    </div>
                  </div>
                ) : null}

                {sending ? (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                      <Loader2 className="h-4 w-4 animate-spin text-claro-blue" aria-hidden />
                      Reviewing your records...
                    </div>
                  </div>
                ) : null}
              </>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Pinned Input Bar */}
          <form className="shrink-0 border-t border-slate-100 p-4" onSubmit={handleFormSubmit}>
            <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 pl-4 focus-within:border-claro-blue focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
              <textarea
                className="max-h-28 min-h-[38px] flex-1 resize-none bg-transparent py-2 text-sm text-slate-900 outline-none focus:outline-none focus-visible:outline-none placeholder:text-slate-400"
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
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                type="submit"
                disabled={!promptInput.trim() || sending}
              >
                <Send className="h-3.5 w-3.5" aria-hidden />
                Send
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function AssistantReplyBubble({ message }: { message: AssistantMessage }) {
  const [copied, setCopied] = useState(false);

  async function copyReply() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex justify-start">
      <article className="max-w-[88%] rounded-2xl rounded-bl-sm border border-slate-200/80 bg-slate-50 px-4 py-3.5 text-sm text-slate-800">
        <RichMessageContent content={message.content} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2">
          <div className="flex items-center gap-1.5">
            <ReadAloudButton text={message.content.replaceAll("**", "")} label="Listen" />
            <button
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 shadow-sm hover:bg-slate-50"
              type="button"
              onClick={copyReply}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-claro-mint" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {message.safety_flags.length ? (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
              Seek clinician care if urgent
            </span>
          ) : null}
        </div>
      </article>
    </div>
  );
}

/**
 * Safely renders bold (**text**), headings (###), bullet lists (- / * / •),
 * and numbered lists (1.) into clean React elements without dangerouslySetInnerHTML.
 */
function RichMessageContent({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: Array<{ kind: "p" | "ul" | "ol" | "h"; items: string[] }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^#{1,4}\s+/.test(line)) {
      blocks.push({ kind: "h", items: [line.replace(/^#{1,4}\s+/, "")] });
    } else if (/^[-*•]\s+/.test(line)) {
      const text = line.replace(/^[-*•]\s+/, "");
      if (blocks[blocks.length - 1]?.kind === "ul") blocks[blocks.length - 1].items.push(text);
      else blocks.push({ kind: "ul", items: [text] });
    } else if (/^\d+\.\s+/.test(line)) {
      const text = line.replace(/^\d+\.\s+/, "");
      if (blocks[blocks.length - 1]?.kind === "ol") blocks[blocks.length - 1].items.push(text);
      else blocks.push({ kind: "ol", items: [text] });
    } else {
      blocks.push({ kind: "p", items: [line] });
    }
  }

  return (
    <div className="space-y-2.5 leading-6">
      {blocks.map((block, idx) => {
        if (block.kind === "h") {
          return (
            <h4 className="pt-1 text-sm font-semibold text-claro-ink" key={idx}>
              {renderInlineBold(block.items[0])}
            </h4>
          );
        }
        if (block.kind === "ul") {
          return (
            <ul className="list-disc space-y-1.5 pl-5" key={idx}>
              {block.items.map((item, i) => (
                <li key={i}>{renderInlineBold(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === "ol") {
          return (
            <ol className="list-decimal space-y-1.5 pl-5" key={idx}>
              {block.items.map((item, i) => (
                <li key={i}>{renderInlineBold(item)}</li>
              ))}
            </ol>
          );
        }
        return <p key={idx}>{renderInlineBold(block.items[0])}</p>;
      })}
    </div>
  );
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong className="font-semibold text-claro-ink" key={idx}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function pluralize(count: number, singular: string, plural?: string) {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

function ScoreRing({ score, status }: { score: number | null; status: string }) {
  const r = 24;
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
    <div className="relative grid h-16 w-16 shrink-0 place-items-center" role="img" aria-label={score === null ? "No wellness score yet" : `Wellness score ${score} out of 100`}>
      <svg className="absolute inset-0 h-16 w-16 -rotate-90" viewBox="0 0 60 60">
        <circle cx="30" cy="30" fill="none" r={r} stroke="#edf2f7" strokeWidth="5" />
        <circle
          cx="30"
          cy="30"
          fill="none"
          r={r}
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
          strokeLinecap="round"
          strokeWidth="5"
        />
      </svg>
      <span className="text-lg font-semibold text-claro-ink">{score ?? "—"}</span>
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
      className="rounded-xl bg-slate-50 px-3 py-2 text-left transition hover:bg-blue-50"
    >
      <p className="text-[10px] font-medium text-slate-500">{label}</p>
      <p
        className={cn(
          "text-base font-semibold",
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
      className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-blue-200 hover:shadow-md"
    >
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", iconBg)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        <p className="truncate text-sm font-semibold text-claro-ink">{value}</p>
        <p className="truncate text-[11px] text-slate-500">{detail}</p>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-claro-blue" aria-hidden />
    </button>
  );
}
