"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  FileText,
  LineChart,
  Loader2,
  Minus,
  Pill,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  TrendingDown,
  TrendingUp
} from "lucide-react";
import { CopyQuestionsButton, formatLocalDate } from "@/components/analysis-helpers";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { apiGet, apiJson } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type ReportHistory = {
  id: number;
  document_id?: number;
  document_title: string;
  source_date: string | null;
  created_at?: string;
  health_score: number;
  health_status: string;
  biomarker_count: number;
  abnormal_biomarker_count: number;
};

type TimelineEvent = {
  id: number;
  event_type: string;
  title: string;
  summary: string;
  event_date: string;
  tags: string[];
  source_type: string;
  metadata: Record<string, unknown>;
};

type GraphPoint = {
  date: string;
  value: number;
  status: string;
  analysis_id: number;
  document_title: string;
};

type TrendInsight = {
  id: number;
  biomarker_name: string;
  biomarker_code: string;
  unit: string;
  label: string;
  report_count: number;
  first_value: number | null;
  latest_value: number | null;
  delta: number | null;
  graph_points: GraphPoint[];
  risk_awareness: string[];
  doctor_prompts: string[];
  model_name: string;
  prompt_version: string;
};

type TrendsTab = "overview" | "trends" | "timeline";

const EVENT_TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "report", label: "Reports" },
  { value: "prescription", label: "Prescriptions" },
  { value: "appointment", label: "Appointments" },
  { value: "vaccination", label: "Vaccines" },
  { value: "symptom", label: "Symptoms" },
  { value: "journal", label: "Journal" },
  { value: "wearable", label: "Wearables" },
  { value: "child_growth", label: "Child Growth" },
  { value: "womens_health", label: "Women's Health" },
  { value: "second_opinion", label: "Second Opinion" },
  { value: "insurance", label: "Insurance" }
];

const LABEL_OPTIONS = [
  { value: "all", label: "All" },
  { value: "worsening", label: "Needs watch" },
  { value: "improving", label: "Improving" },
  { value: "fluctuating", label: "Fluctuating" },
  { value: "stable", label: "Stable" }
];

export default function TrendsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const chartSectionRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<TrendsTab>("overview");
  const [reports, setReports] = useState<ReportHistory[]>([]);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [insights, setInsights] = useState<TrendInsight[]>([]);
  const [selectedInsightId, setSelectedInsightId] = useState<number | null>(null);
  const [chartFlash, setChartFlash] = useState(false);

  const [eventTypeFilter, setEventTypeFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [timelineQuery, setTimelineQuery] = useState("");
  const [trendQuery, setTrendQuery] = useState("");
  const [labelFilter, setLabelFilter] = useState("all");
  const [showSingleReadings, setShowSingleReadings] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    loadTrends(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  async function loadTrends(isInitial = false) {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setErrorMsg("");

    try {
      await apiJson<unknown>("/health-trends/insights/", { method: "POST", token });
      const [reportData, timelineData, trendData] = await Promise.all([
        apiGet<ReportHistory[]>("/health-trends/reports/", token),
        apiGet<TimelineEvent[]>("/health-trends/timeline/", token),
        apiGet<TrendInsight[]>("/health-trends/biomarkers/", token)
      ]);
      setReports(reportData);
      setEvents(timelineData);
      setInsights(trendData);
      setSelectedInsightId((curr) => {
        if (curr && trendData.some((item) => item.id === curr)) return curr;
        const prioritized =
          trendData.find((item) => item.report_count >= 2 && item.label === "worsening") ??
          trendData.find((item) => item.report_count >= 2) ??
          trendData[0];
        return prioritized?.id ?? null;
      });
    } catch {
      setErrorMsg("Could not refresh trends right now. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  // Build map from report analysis ID -> document ID for direct "Open report" links
  const reportDocIdByAnalysisId = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of reports) {
      if (r.document_id) map.set(r.id, r.document_id);
    }
    return map;
  }, [reports]);

  // Chronological reports (oldest -> newest) for wellness score sparkline
  const chronologicalReports = useMemo(() => {
    return [...reports].sort((a, b) => {
      const da = a.source_date ?? a.created_at ?? "";
      const db = b.source_date ?? b.created_at ?? "";
      return da.localeCompare(db);
    });
  }, [reports]);

  const multiPointInsights = useMemo(
    () => insights.filter((item) => item.report_count >= 2),
    [insights]
  );

  const singlePointInsights = useMemo(
    () => insights.filter((item) => item.report_count < 2),
    [insights]
  );

  const improvingInsights = useMemo(
    () => multiPointInsights.filter((item) => item.label === "improving"),
    [multiPointInsights]
  );

  const watchingInsights = useMemo(
    () => multiPointInsights.filter((item) => item.label === "worsening" || item.label === "fluctuating"),
    [multiPointInsights]
  );

  const filteredMultiInsights = useMemo(() => {
    const q = trendQuery.trim().toLowerCase();
    return multiPointInsights.filter((item) => {
      const matchesLabel = labelFilter === "all" || item.label === labelFilter;
      const matchesQ =
        !q || [item.biomarker_name, item.biomarker_code].join(" ").toLowerCase().includes(q);
      return matchesLabel && matchesQ;
    });
  }, [multiPointInsights, labelFilter, trendQuery]);

  const filteredSingleInsights = useMemo(() => {
    const q = trendQuery.trim().toLowerCase();
    if (!q) return singlePointInsights;
    return singlePointInsights.filter((item) =>
      [item.biomarker_name, item.biomarker_code].join(" ").toLowerCase().includes(q)
    );
  }, [singlePointInsights, trendQuery]);

  const selectedInsight = useMemo(
    () =>
      insights.find((item) => item.id === selectedInsightId) ??
      multiPointInsights[0] ??
      insights[0] ??
      null,
    [insights, multiPointInsights, selectedInsightId]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const ev of events) {
      const y = ev.event_date?.slice(0, 4);
      if (y && /^\d{4}$/.test(y)) years.add(y);
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = timelineQuery.trim().toLowerCase();
    return events.filter((ev) => {
      const matchesType = eventTypeFilter === "all" || ev.event_type === eventTypeFilter;
      const matchesYear = yearFilter === "all" || ev.event_date?.startsWith(yearFilter);
      const matchesQ = !q || [ev.title, ev.summary, ...ev.tags].join(" ").toLowerCase().includes(q);
      return matchesType && matchesYear && matchesQ;
    });
  }, [events, eventTypeFilter, yearFilter, timelineQuery]);

  const groupedEvents = useMemo(() => groupEventsByMonth(filteredEvents), [filteredEvents]);

  function openInsight(insightId: number) {
    setSelectedInsightId(insightId);
    setActiveTab("trends");
    setChartFlash(true);
    window.setTimeout(() => {
      chartSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
    window.setTimeout(() => setChartFlash(false), 1100);
  }

  function openEventDocument(ev: TimelineEvent) {
    const docId = ev.metadata?.document_id;
    if (!docId) return;
    if (ev.event_type === "report") router.push(`/reports?document=${docId}`);
    else if (ev.event_type === "prescription") router.push(`/prescriptions?document=${docId}`);
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your health trends" />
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

  const latestReport = chronologicalReports[chronologicalReports.length - 1] ?? null;
  const previousReport =
    chronologicalReports.length >= 2 ? chronologicalReports[chronologicalReports.length - 2] : null;
  const scoreDelta =
    latestReport && previousReport ? latestReport.health_score - previousReport.health_score : null;

  const friendlyHeadline =
    reports.length === 0
      ? "Your health story starts here"
      : multiPointInsights.length === 0
        ? "Great start — one more report unlocks trend lines"
        : watchingInsights.length > 0 && improvingInsights.length > 0
          ? `${improvingInsights.length} improving, ${watchingInsights.length} to keep an eye on`
          : watchingInsights.length > 0
            ? `${watchingInsights.length} marker${watchingInsights.length === 1 ? "" : "s"} worth watching`
            : improvingInsights.length > 0
              ? `${improvingInsights.length} marker${improvingInsights.length === 1 ? " is" : "s are"} moving in the right direction`
              : "Your tracked markers look steady";

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Warm Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Timeline &amp; Trends</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            {friendlyHeadline}
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Track how your test values and health milestones change over time, without spreadsheets or guesswork.
          </p>
        </div>

        <button
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          type="button"
          disabled={refreshing}
          onClick={() => loadTrends(false)}
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          {refreshing ? "Updating..." : "Refresh"}
        </button>
      </div>

      {errorMsg ? (
        <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {errorMsg}
        </div>
      ) : null}

      {/* Empty State */}
      {reports.length === 0 && events.length === 0 ? (
        <div className="mt-8 rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
            <Sparkles className="h-7 w-7" aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-semibold text-claro-ink">Analyze your first report or prescription</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            Once you analyze a lab report or prescription, MedClaro automatically builds your timeline and watches key markers over time.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
              type="button"
              onClick={() => router.push("/reports")}
            >
              Go to Lab Reports
            </button>
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => router.push("/prescriptions")}
            >
              Go to Prescriptions
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-7 space-y-6">
          {/* Calm 3-Tab Navigation */}
          <nav className="flex gap-6 overflow-x-auto border-b border-slate-200 px-1" aria-label="Trends navigation">
            {(
              [
                { key: "overview", label: "Overview" },
                {
                  key: "trends",
                  label: multiPointInsights.length
                    ? `Trends (${multiPointInsights.length})`
                    : `Markers (${insights.length})`
                },
                { key: "timeline", label: `Timeline (${events.length})` }
              ] as Array<{ key: TrendsTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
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

          {/* ---------- TAB 1: CALM OVERVIEW ---------- */}
          {activeTab === "overview" ? (
            <div className="space-y-6">
              {/* Wellness Trajectory Hero */}
              {latestReport ? (
                <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7">
                  <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Wellness Score Trajectory
                      </p>
                      <div className="mt-2 flex flex-wrap items-baseline gap-3">
                        <span className="text-4xl font-semibold text-claro-ink">{latestReport.health_score}</span>
                        <span className="text-sm text-slate-500">/ 100 latest</span>
                        {scoreDelta !== null ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              scoreDelta > 0
                                ? "bg-emerald-50 text-emerald-700"
                                : scoreDelta < 0
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                            )}
                          >
                            {scoreDelta > 0 ? (
                              <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                            ) : scoreDelta < 0 ? (
                              <TrendingDown className="h-3.5 w-3.5" aria-hidden />
                            ) : null}
                            {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} since last report
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-sm text-slate-600">
                        Based on {reports.length} analyzed report{reports.length === 1 ? "" : "s"} · Latest:{" "}
                        <button
                          className="font-semibold text-claro-blue hover:underline"
                          type="button"
                          onClick={() =>
                            router.push(
                              latestReport.document_id ? `/reports?document=${latestReport.document_id}` : "/reports"
                            )
                          }
                        >
                          {latestReport.document_title}
                        </button>
                      </p>
                    </div>

                    {chronologicalReports.length >= 2 ? (
                      <div className="w-full md:w-64">
                        <AreaSparkline
                          values={chronologicalReports.map((r) => r.health_score)}
                          labels={chronologicalReports.map((r) =>
                            formatLocalDate(r.source_date ?? r.created_at)
                          )}
                          color={scoreDelta !== null && scoreDelta < 0 ? "#c2415b" : "#1f6feb"}
                        />
                      </div>
                    ) : (
                      <button
                        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-blue-50 px-4 text-sm font-semibold text-claro-blue transition hover:bg-blue-100"
                        type="button"
                        onClick={() => router.push("/reports")}
                      >
                        Add another report
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </button>
                    )}
                  </div>

                  {/* Quick Jump Chips */}
                  <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    <QuickPill
                      label="Worth watching"
                      count={watchingInsights.length}
                      tone={watchingInsights.length ? "red" : "slate"}
                      onClick={() => {
                        setLabelFilter(watchingInsights.length ? "worsening" : "all");
                        setActiveTab("trends");
                      }}
                    />
                    <QuickPill
                      label="Improving"
                      count={improvingInsights.length}
                      tone={improvingInsights.length ? "green" : "slate"}
                      onClick={() => {
                        setLabelFilter(improvingInsights.length ? "improving" : "all");
                        setActiveTab("trends");
                      }}
                    />
                    <QuickPill
                      label="All tracked markers"
                      count={insights.length}
                      tone="slate"
                      onClick={() => {
                        setLabelFilter("all");
                        setActiveTab("trends");
                      }}
                    />
                  </div>
                </section>
              ) : null}

              {/* Single-report gentle nudge */}
              {reports.length === 1 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 px-5 py-4 text-sm text-slate-800">
                  <span>
                    <strong className="text-claro-ink">You&apos;re off to a great start!</strong> Upload another lab report later to see interactive trend lines for every test.
                  </span>
                  <button
                    className="inline-flex items-center gap-1.5 font-semibold text-claro-blue hover:underline"
                    type="button"
                    onClick={() => router.push("/reports")}
                  >
                    Upload report <ArrowRight className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ) : null}

              {/* Spotlight: What's Changing (when 2+ readings exist) */}
              {multiPointInsights.length > 0 ? (
                <div className="grid gap-5 md:grid-cols-2">
                  <SpotlightCard
                    title="Worth watching"
                    emptyText="No markers are worsening right now."
                    icon={<ArrowUpRight className="h-4 w-4 text-rose-600" aria-hidden />}
                    items={watchingInsights.slice(0, 4)}
                    onSelect={openInsight}
                    accent="rose"
                  />
                  <SpotlightCard
                    title="Improving"
                    emptyText="Upload follow-up reports to see improvements here."
                    icon={<ArrowDownRight className="h-4 w-4 text-emerald-600" aria-hidden />}
                    items={improvingInsights.slice(0, 4)}
                    onSelect={openInsight}
                    accent="emerald"
                  />
                </div>
              ) : null}

              {/* Recent Activity Preview */}
              {events.length > 0 ? (
                <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-base font-semibold text-claro-ink">Recent activity</h2>
                    <button
                      className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue hover:underline"
                      type="button"
                      onClick={() => setActiveTab("timeline")}
                    >
                      Full timeline <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                  <div className="mt-4 divide-y divide-slate-100">
                    {events.slice(0, 4).map((ev) => {
                      const meta = eventVisualMeta(ev.event_type);
                      const Icon = meta.icon;
                      const canOpen =
                        Boolean(ev.metadata?.document_id) &&
                        (ev.event_type === "report" || ev.event_type === "prescription");
                      return (
                        <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={ev.id}>
                          <div className="flex min-w-0 items-center gap-3">
                            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", meta.iconBg)}>
                              <Icon className="h-4 w-4" aria-hidden />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-claro-ink">{ev.title}</p>
                              <p className="truncate text-xs text-slate-500">
                                {formatLocalDate(ev.event_date)} · {ev.summary}
                              </p>
                            </div>
                          </div>
                          {canOpen ? (
                            <button
                              className="shrink-0 text-xs font-semibold text-claro-blue hover:underline"
                              type="button"
                              onClick={() => openEventDocument(ev)}
                            >
                              Open →
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {/* ---------- TAB 2: INTERACTIVE BIOMARKER TRENDS ---------- */}
          {activeTab === "trends" ? (
            <div className="space-y-6">
              {/* Interactive Chart Spotlight */}
              {selectedInsight ? (
                <div ref={chartSectionRef}>
                  <InteractiveTrendDetail
                    insight={selectedInsight}
                    flash={chartFlash}
                    reportDocIdByAnalysisId={reportDocIdByAnalysisId}
                    onOpenReport={(docId) => router.push(`/reports?document=${docId}`)}
                  />
                </div>
              ) : null}

              {/* Clean Filter Row */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {LABEL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLabelFilter(opt.value)}
                      className={cn(
                        "rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
                        labelFilter === opt.value
                          ? "bg-claro-ink text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <label className="relative block sm:w-52">
                  <span className="sr-only">Search tests</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-claro-blue"
                    placeholder="Find a test..."
                    value={trendQuery}
                    onChange={(e) => setTrendQuery(e.target.value)}
                  />
                </label>
              </div>

              {/* Tracked Over Time (2+ readings) */}
              {multiPointInsights.length > 0 ? (
                <section className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Tracked over time ({filteredMultiInsights.length})
                  </h2>
                  {filteredMultiInsights.length === 0 ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-8">
                      <EmptyState title="No matching trends" message="Try switching back to All or clearing search." />
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredMultiInsights.map((insight) => {
                        const pct = percentChange(insight.first_value, insight.latest_value);
                        const isSelected = selectedInsight?.id === insight.id;
                        return (
                          <button
                            key={insight.id}
                            type="button"
                            onClick={() => openInsight(insight.id)}
                            className={cn(
                              "rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-200 hover:shadow-md",
                              isSelected ? "border-claro-blue ring-2 ring-blue-100" : "border-slate-200/80"
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="line-clamp-1 text-sm font-semibold text-claro-ink">
                                {insight.biomarker_name}
                              </span>
                              <TrendBadge label={insight.label} />
                            </div>
                            <div className="mt-3 flex items-end justify-between gap-3">
                              <div>
                                <p className="text-xl font-semibold text-claro-ink">
                                  {formatVal(insight.latest_value)}{" "}
                                  <span className="text-xs font-normal text-slate-500">{insight.unit}</span>
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {formatVal(insight.first_value)} → {formatVal(insight.latest_value)}
                                  {pct !== null ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}
                                </p>
                              </div>
                              <MiniSparkline points={insight.graph_points.map((p) => p.value)} label={insight.label} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : null}

              {/* Quiet collapsible Single Readings section */}
              {filteredSingleInsights.length > 0 ? (
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
                  <button
                    className="flex w-full items-center justify-between gap-3 text-left"
                    type="button"
                    aria-expanded={showSingleReadings || multiPointInsights.length === 0}
                    onClick={() => setShowSingleReadings((v) => !v)}
                  >
                    <div>
                      <h2 className="text-sm font-semibold text-claro-ink">
                        Waiting for a 2nd report ({filteredSingleInsights.length})
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        These markers only have 1 reading so far — add a future report to see their trend line.
                      </p>
                    </div>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 shrink-0 text-slate-400 transition",
                        (showSingleReadings || multiPointInsights.length === 0) && "rotate-180"
                      )}
                      aria-hidden
                    />
                  </button>

                  {showSingleReadings || multiPointInsights.length === 0 ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {filteredSingleInsights.map((insight) => (
                        <button
                          key={insight.id}
                          type="button"
                          onClick={() => openInsight(insight.id)}
                          className={cn(
                            "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition hover:border-blue-200 hover:bg-blue-50/40",
                            selectedInsight?.id === insight.id
                              ? "border-claro-blue bg-blue-50/70"
                              : "border-slate-200 bg-slate-50/70"
                          )}
                        >
                          <span className="font-semibold text-claro-ink">{insight.biomarker_name}</span>
                          <span className="text-slate-600">
                            {formatVal(insight.latest_value)} {insight.unit}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : null}

          {/* ---------- TAB 3: CLEAN TIMELINE ---------- */}
          {activeTab === "timeline" ? (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {EVENT_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setEventTypeFilter(opt.value)}
                      className={cn(
                        "rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
                        eventTypeFilter === opt.value
                          ? "bg-claro-ink text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {availableYears.length > 1 ? (
                    <select
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-claro-blue"
                      value={yearFilter}
                      onChange={(e) => setYearFilter(e.target.value)}
                      aria-label="Filter by year"
                    >
                      <option value="all">All years</option>
                      {availableYears.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <label className="relative block flex-1 sm:w-52">
                    <span className="sr-only">Search timeline</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-claro-blue"
                      placeholder="Search events..."
                      value={timelineQuery}
                      onChange={(e) => setTimelineQuery(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              {groupedEvents.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10">
                  <EmptyState title="No matching events" message="Try clearing your search or selecting All." />
                </div>
              ) : (
                <div className="space-y-7">
                  {groupedEvents.map((group) => (
                    <section key={group.key}>
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {group.label}
                      </h2>
                      <div className="mt-3 space-y-3 border-l-2 border-slate-200 pl-5">
                        {group.events.map((ev) => {
                          const canOpen =
                            Boolean(ev.metadata?.document_id) &&
                            (ev.event_type === "report" || ev.event_type === "prescription");
                          const meta = eventVisualMeta(ev.event_type);
                          const Icon = meta.icon;

                          return (
                            <article
                              key={ev.id}
                              className="relative rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-200 sm:p-5"
                            >
                              <span
                                className={cn(
                                  "absolute -left-[31px] top-5 h-4 w-4 rounded-full ring-4 ring-claro-background",
                                  meta.dotBg
                                )}
                                aria-hidden
                              />
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex min-w-0 items-start gap-3">
                                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", meta.iconBg)}>
                                    <Icon className="h-5 w-5" aria-hidden />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-slate-500">
                                      {formatLocalDate(ev.event_date)} · {meta.label}
                                    </p>
                                    <h3 className="mt-0.5 text-base font-semibold text-claro-ink">{ev.title}</h3>
                                    <p className="mt-1 text-sm leading-6 text-slate-600">{ev.summary}</p>
                                  </div>
                                </div>

                                {canOpen ? (
                                  <button
                                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-50 px-3 py-1.5 text-xs font-semibold text-claro-blue transition hover:bg-blue-50"
                                    type="button"
                                    onClick={() => openEventDocument(ev)}
                                  >
                                    Open <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                                  </button>
                                ) : null}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      <p className="mt-8 text-center text-xs text-slate-500">
        Trends highlight patterns across your saved records and do not diagnose any condition.
      </p>
    </div>
  );
}

function InteractiveTrendDetail({
  insight,
  flash,
  reportDocIdByAnalysisId,
  onOpenReport
}: {
  insight: TrendInsight;
  flash: boolean;
  reportDocIdByAnalysisId: Map<number, number>;
  onOpenReport: (docId: number) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const points = insight.graph_points;
  const pct = percentChange(insight.first_value, insight.latest_value);
  const width = 680;
  const height = 230;
  const padLeft = 48;
  const padRight = 28;
  const padTop = 30;
  const padBottom = 34;

  const values = points.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const padding = (rawMax - rawMin || Math.max(Math.abs(rawMax) * 0.2, 1)) * 0.2;
  const yMin = Math.max(0, rawMin - padding);
  const yMax = rawMax + padding;
  const ySpan = yMax - yMin || 1;

  const coords = points.map((p, i) => ({
    ...p,
    x: padLeft + (i / Math.max(points.length - 1, 1)) * (width - padLeft - padRight),
    y: height - padBottom - ((p.value - yMin) / ySpan) * (height - padTop - padBottom)
  }));

  const linePath = coords.map((p) => `${p.x},${p.y}`).join(" ");
  const areaPath =
    coords.length >= 2
      ? `M ${coords[0].x} ${height - padBottom} L ${coords.map((p) => `${p.x} ${p.y}`).join(" L ")} L ${coords[coords.length - 1].x} ${height - padBottom} Z`
      : "";

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const lineColor =
    insight.label === "worsening"
      ? "#e11d48"
      : insight.label === "improving"
        ? "#059669"
        : "#1f6feb";
  const gradId = `trend-grad-${insight.id}`;

  return (
    <section
      className={cn(
        "rounded-3xl border bg-white p-6 shadow-sm transition",
        flash ? "border-claro-blue ring-2 ring-blue-200" : "border-slate-200/80"
      )}
    >
      {/* Header + Previous -> Latest pill */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-semibold text-claro-ink">{insight.biomarker_name}</h2>
            <TrendBadge label={insight.label} />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
            <span className="text-2xl font-semibold text-claro-ink">
              {formatVal(insight.latest_value)}{" "}
              <span className="text-sm font-normal text-slate-500">{insight.unit}</span>
            </span>
            {points.length >= 2 && insight.delta !== null ? (
              <span className="text-slate-600">
                from {formatVal(insight.first_value)} ({insight.delta > 0 ? "+" : ""}
                {formatVal(insight.delta)}
                {pct !== null ? `, ${pct > 0 ? "+" : ""}${pct}%` : ""})
              </span>
            ) : (
              <span className="text-slate-500">Single reading so far</span>
            )}
          </div>
        </div>
        <CopyQuestionsButton
          questions={insight.doctor_prompts}
          heading={`Questions about my ${insight.biomarker_name}:`}
          label="Copy doctor questions"
        />
      </div>

      {/* Interactive Gradient Area Chart */}
      <div className="relative mt-5 rounded-2xl bg-slate-50/90 p-4">
        {points.length < 2 ? (
          <p className="py-8 text-center text-sm text-slate-600">
            Recorded <strong>{formatVal(insight.latest_value)} {insight.unit}</strong> on{" "}
            {formatLocalDate(points[0]?.date)}. Add one more lab report with {insight.biomarker_name} to see a live trend chart.
          </p>
        ) : (
          <>
            <svg
              className="h-auto w-full select-none"
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${insight.biomarker_name} interactive trend chart`}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={lineColor} stopOpacity="0.22" />
                  <stop offset="100%" stopColor={lineColor} stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Soft horizontal gridlines + Y labels */}
              {[0, 0.5, 1].map((t) => {
                const y = height - padBottom - t * (height - padTop - padBottom);
                const val = yMin + t * ySpan;
                return (
                  <g key={t}>
                    <line
                      stroke="#e2e8f0"
                      strokeDasharray={t === 0 ? undefined : "4 4"}
                      strokeWidth="1"
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                    />
                    <text fill="#94a3b8" fontSize="11" textAnchor="end" x={padLeft - 8} y={y + 4}>
                      {formatAxisVal(val)}
                    </text>
                  </g>
                );
              })}

              {/* Gradient fill + line */}
              <path d={areaPath} fill={`url(#${gradId})`} />
              <polyline
                fill="none"
                points={linePath}
                stroke={lineColor}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="3.5"
              />

              {/* Data points */}
              {coords.map((pt, idx) => {
                const isHov = hoveredIdx === idx;
                return (
                  <g
                    key={`${pt.analysis_id}-${idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() => setHoveredIdx(idx)}
                  >
                    <circle cx={pt.x} cy={pt.y} fill="transparent" r="18" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      fill={pt.status === "normal" ? "#22a06b" : "#c2415b"}
                      r={isHov ? 8 : 6}
                      stroke="#ffffff"
                      strokeWidth="2.5"
                    />
                    <text fill="#17202a" fontSize="12" fontWeight="600" textAnchor="middle" x={pt.x} y={pt.y - 13}>
                      {formatVal(pt.value)}
                    </text>
                    <text fill="#64748b" fontSize="11" textAnchor="middle" x={pt.x} y={height - 10}>
                      {formatLocalDate(pt.date)}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Hover detail readout */}
            {activePoint ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs shadow-sm">
                <span className="text-slate-700">
                  <strong>{formatLocalDate(activePoint.date)}:</strong> {formatVal(activePoint.value)} {insight.unit} ·{" "}
                  <span className="capitalize">{activePoint.status}</span> · {activePoint.document_title}
                </span>
                {reportDocIdByAnalysisId.get(activePoint.analysis_id) ? (
                  <button
                    className="font-semibold text-claro-blue hover:underline"
                    type="button"
                    onClick={() => onOpenReport(reportDocIdByAnalysisId.get(activePoint.analysis_id)!)}
                  >
                    Open report →
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-center text-[11px] text-slate-400">
                Hover or tap any dot to inspect its source report
              </p>
            )}
          </>
        )}
      </div>

      {/* Collapsible Data Table */}
      <button
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-claro-ink"
        type="button"
        aria-expanded={showTable}
        onClick={() => setShowTable((v) => !v)}
      >
        <ChevronDown className={cn("h-4 w-4 transition", showTable && "rotate-180")} aria-hidden />
        {showTable ? "Hide readings table" : `Show all ${points.length} readings`}
      </button>

      {showTable ? (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200/80">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Result</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {points.map((pt) => {
                const docId = reportDocIdByAnalysisId.get(pt.analysis_id);
                return (
                  <tr key={`${pt.analysis_id}-${pt.date}`}>
                    <td className="px-4 py-2.5 text-slate-600">{formatLocalDate(pt.date)}</td>
                    <td className="px-4 py-2.5 font-semibold text-claro-ink">
                      {formatVal(pt.value)} {insight.unit}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                          pt.status === "normal"
                            ? "bg-emerald-50 text-emerald-700"
                            : pt.status === "critical"
                              ? "bg-red-100 text-red-800"
                              : pt.status === "low"
                                ? "bg-amber-50 text-amber-800"
                                : "bg-rose-50 text-rose-700"
                        )}
                      >
                        {pt.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {docId ? (
                        <button
                          className="font-medium text-claro-blue hover:underline"
                          type="button"
                          onClick={() => onOpenReport(docId)}
                        >
                          {pt.document_title}
                        </button>
                      ) : (
                        <span className="text-slate-600">{pt.document_title}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Pattern & Questions */}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-slate-50 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-claro-mint" aria-hidden /> What this pattern means
          </p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
            {insight.risk_awareness.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-blue-50/70 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <Stethoscope className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Ask your doctor
          </p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
            {insight.doctor_prompts.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SpotlightCard({
  title,
  emptyText,
  icon,
  items,
  accent,
  onSelect
}: {
  title: string;
  emptyText: string;
  icon: React.ReactNode;
  items: TrendInsight[];
  accent: "rose" | "emerald";
  onSelect: (id: number) => void;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border p-5",
        accent === "rose" ? "border-rose-200/80 bg-rose-50/40" : "border-emerald-200/80 bg-emerald-50/40"
      )}
    >
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-sm font-semibold text-claro-ink">{title}</h2>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {items.map((item) => {
            const pct = percentChange(item.first_value, item.latest_value);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 text-left shadow-sm transition hover:ring-2 hover:ring-blue-200"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-claro-ink">{item.biomarker_name}</p>
                  <p className="text-xs text-slate-500">
                    {formatVal(item.first_value)} → {formatVal(item.latest_value)} {item.unit}
                    {pct !== null ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}
                  </p>
                </div>
                <MiniSparkline points={item.graph_points.map((p) => p.value)} label={item.label} />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function QuickPill({
  label,
  count,
  tone,
  onClick
}: {
  label: string;
  count: number;
  tone: "green" | "red" | "slate";
  onClick: () => void;
}) {
  const styles = {
    green: "bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
    red: "bg-rose-50 text-rose-800 hover:bg-rose-100",
    slate: "bg-slate-100 text-slate-700 hover:bg-slate-200"
  }[tone];
  return (
    <button
      className={cn("inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition", styles)}
      type="button"
      onClick={onClick}
    >
      <span>{label}</span>
      <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[11px]">{count}</span>
    </button>
  );
}

function AreaSparkline({
  values,
  labels,
  color
}: {
  values: number[];
  labels: string[];
  color: string;
}) {
  const w = 240;
  const h = 72;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || 1;
  const pts = values.map((v, i) => ({
    x: 10 + (i / Math.max(values.length - 1, 1)) * (w - 20),
    y: h - 18 - ((v - min) / spread) * (h - 30)
  }));
  const line = pts.map((p) => `${p.x},${p.y}`).join(" ");
  const area = `M ${pts[0].x} ${h - 14} L ${pts.map((p) => `${p.x} ${p.y}`).join(" L ")} L ${pts[pts.length - 1].x} ${h - 14} Z`;

  return (
    <div>
      <svg className="h-[72px] w-full" viewBox={`0 0 ${w} ${h}`} aria-hidden>
        <defs>
          <linearGradient id="score-area-grad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#score-area-grad)" />
        <polyline fill="none" points={line} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
        {pts.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} fill={color} r="4" stroke="#ffffff" strokeWidth="2" />
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-slate-400">
        <span>{labels[0]}</span>
        <span>{labels[labels.length - 1]}</span>
      </div>
    </div>
  );
}

function MiniSparkline({ points, label }: { points: number[]; label: string }) {
  if (points.length < 2) return null;
  const w = 72;
  const h = 28;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const spread = max - min || 1;
  const poly = points
    .map((v, i) => `${4 + (i / (points.length - 1)) * (w - 8)},${h - 4 - ((v - min) / spread) * (h - 8)}`)
    .join(" ");
  const color = label === "worsening" ? "#e11d48" : label === "improving" ? "#059669" : "#1f6feb";
  return (
    <svg className="h-7 w-[72px] shrink-0" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline fill="none" points={poly} stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </svg>
  );
}

function TrendBadge({ label }: { label: string }) {
  const map: Record<string, { text: string; cls: string; icon: typeof Minus }> = {
    improving: { text: "Improving", cls: "bg-emerald-50 text-emerald-700", icon: ArrowDownRight },
    worsening: { text: "Needs watch", cls: "bg-rose-50 text-rose-700", icon: ArrowUpRight },
    fluctuating: { text: "Fluctuating", cls: "bg-amber-50 text-amber-800", icon: Activity },
    stable: { text: "Stable", cls: "bg-blue-50 text-claro-blue", icon: Minus },
    insufficient_data: { text: "1 reading", cls: "bg-slate-100 text-slate-600", icon: Minus }
  };
  const info = map[label] ?? { text: label.replaceAll("_", " "), cls: "bg-slate-100 text-slate-600", icon: Minus };
  const Icon = info.icon;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", info.cls)}>
      <Icon className="h-3 w-3" aria-hidden />
      {info.text}
    </span>
  );
}

function eventVisualMeta(eventType: string) {
  if (eventType === "prescription") {
    return { label: "Prescription", icon: Pill, iconBg: "bg-teal-50 text-teal-700", dotBg: "bg-teal-600" };
  }
  if (eventType === "report") {
    return { label: "Lab report", icon: FileText, iconBg: "bg-blue-50 text-claro-blue", dotBg: "bg-claro-blue" };
  }
  return { label: eventType.replaceAll("_", " "), icon: Activity, iconBg: "bg-amber-50 text-amber-700", dotBg: "bg-amber-500" };
}

function groupEventsByMonth(events: TimelineEvent[]) {
  const groups = new Map<string, { key: string; label: string; events: TimelineEvent[] }>();
  for (const ev of events) {
    const match = ev.event_date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const localDate = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(ev.event_date);
    const key = `${localDate.getFullYear()}-${localDate.getMonth()}`;
    const label = localDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const existing = groups.get(key) ?? { key, label, events: [] };
    existing.events.push(ev);
    groups.set(key, existing);
  }
  return Array.from(groups.values());
}

function percentChange(first: number | null, latest: number | null): number | null {
  if (first === null || latest === null || first === 0) return null;
  return Math.round(((latest - first) / Math.abs(first)) * 100);
}

function formatVal(value: number | null) {
  return value === null ? "n/a" : Number(value).toLocaleString();
}

function formatAxisVal(value: number) {
  if (Math.abs(value) >= 100) return Math.round(value).toString();
  return Number(value.toFixed(1)).toString();
}
