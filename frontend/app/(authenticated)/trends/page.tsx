"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  FileText,
  LineChart,
  Loader2,
  Minus,
  Pill,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope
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
  graph_points: Array<{
    date: string;
    value: number;
    status: string;
    analysis_id: number;
    document_title: string;
  }>;
  risk_awareness: string[];
  doctor_prompts: string[];
  model_name: string;
  prompt_version: string;
};

type TrendsTab = "timeline" | "biomarkers" | "reports";

const EVENT_TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "report", label: "Lab reports" },
  { value: "prescription", label: "Prescriptions" },
  { value: "symptom", label: "Symptoms" },
  { value: "journal", label: "Journal" }
];

const LABEL_OPTIONS = [
  { value: "all", label: "All" },
  { value: "worsening", label: "Needs watch" },
  { value: "improving", label: "Improving" },
  { value: "fluctuating", label: "Fluctuating" },
  { value: "stable", label: "Stable" },
  { value: "insufficient_data", label: "1 reading" }
];

export default function TrendsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();

  const [activeTab, setActiveTab] = useState<TrendsTab>("timeline");
  const [reports, setReports] = useState<ReportHistory[]>([]);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [insights, setInsights] = useState<TrendInsight[]>([]);
  const [selectedInsightId, setSelectedInsightId] = useState<number | null>(null);

  const [eventTypeFilter, setEventTypeFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [labelFilter, setLabelFilter] = useState("all");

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
        // Prefer a biomarker that actually has 2+ readings so the chart shines immediately
        const multiPoint = trendData.find((item) => item.report_count >= 2);
        return multiPoint?.id ?? trendData[0]?.id ?? null;
      });
    } catch {
      setErrorMsg("Could not update your timeline. Analyze at least one lab report or prescription first.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const ev of events) {
      const y = ev.event_date?.slice(0, 4);
      if (y && /^\d{4}$/.test(y)) years.add(y);
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      const matchesType = eventTypeFilter === "all" || ev.event_type === eventTypeFilter;
      const matchesYear = yearFilter === "all" || ev.event_date?.startsWith(yearFilter);
      const matchesQ =
        !q || [ev.title, ev.summary, ...ev.tags].join(" ").toLowerCase().includes(q);
      return matchesType && matchesYear && matchesQ;
    });
  }, [events, eventTypeFilter, yearFilter, searchQuery]);

  const groupedEvents = useMemo(() => groupEventsByMonth(filteredEvents), [filteredEvents]);

  const filteredInsights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...insights]
      .filter((item) => {
        const matchesLabel = labelFilter === "all" || item.label === labelFilter;
        const matchesQ =
          !q || [item.biomarker_name, item.biomarker_code].join(" ").toLowerCase().includes(q);
        return matchesLabel && matchesQ;
      })
      .sort((a, b) => b.report_count - a.report_count || a.biomarker_name.localeCompare(b.biomarker_name));
  }, [insights, labelFilter, searchQuery]);

  const selectedInsight = useMemo(
    () =>
      filteredInsights.find((item) => item.id === selectedInsightId) ??
      insights.find((item) => item.id === selectedInsightId) ??
      filteredInsights[0] ??
      null,
    [filteredInsights, insights, selectedInsightId]
  );

  const trendCounts = useMemo(() => {
    const counts: Record<string, number> = { all: insights.length };
    for (const item of insights) {
      counts[item.label] = (counts[item.label] ?? 0) + 1;
    }
    return counts;
  }, [insights]);

  function openSourceDocument(event: TimelineEvent) {
    const docId = event.metadata?.document_id;
    if (!docId) return;
    if (event.event_type === "report") router.push(`/reports?document=${docId}`);
    else if (event.event_type === "prescription") router.push(`/prescriptions?document=${docId}`);
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your health timeline" />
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
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Warm Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Timeline &amp; Trends</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            See how your health changes over time
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Track reports, prescriptions, and key test values together in one calm timeline.
          </p>
        </div>

        <button
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          type="button"
          disabled={refreshing}
          onClick={() => loadTrends(false)}
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          {refreshing ? "Refreshing..." : "Refresh trends"}
        </button>
      </div>

      {errorMsg ? (
        <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {errorMsg}
        </div>
      ) : null}

      {/* Calm At-a-Glance Summary Strip */}
      <div className="mt-6 grid grid-cols-3 gap-3 sm:gap-4">
        <SummaryStat icon={CalendarDays} label="Timeline events" value={events.length} onClick={() => setActiveTab("timeline")} active={activeTab === "timeline"} />
        <SummaryStat icon={LineChart} label="Tracked markers" value={insights.length} onClick={() => setActiveTab("biomarkers")} active={activeTab === "biomarkers"} />
        <SummaryStat icon={FileText} label="Analyzed reports" value={reports.length} onClick={() => setActiveTab("reports")} active={activeTab === "reports"} />
      </div>

      {/* Empty State if no data at all */}
      {reports.length === 0 && events.length === 0 ? (
        <div className="mt-8 rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
            <Sparkles className="h-7 w-7" aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-semibold text-claro-ink">Your health timeline starts with one report</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            Analyze a lab report or prescription and we&apos;ll automatically build your timeline and track biomarker changes over time.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
              type="button"
              onClick={() => router.push("/reports")}
            >
              Analyze a lab report
            </button>
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => router.push("/prescriptions")}
            >
              Analyze a prescription
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-7 space-y-6">
          {/* Airy Underline Tabs */}
          <nav className="flex gap-6 overflow-x-auto border-b border-slate-200 px-1" aria-label="Trends sections">
            {(
              [
                { key: "timeline", label: "Timeline" },
                { key: "biomarkers", label: `Biomarker Trends (${insights.length})` },
                { key: "reports", label: `Report History (${reports.length})` }
              ] as Array<{ key: TrendsTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setSearchQuery("");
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

          {/* TAB 1: TIMELINE */}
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
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </label>
                </div>
              </div>

              {groupedEvents.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10">
                  <EmptyState title="No matching events" message="Try clearing your search or selecting All events." />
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
                          const canOpen = Boolean(ev.metadata?.document_id) && (ev.event_type === "report" || ev.event_type === "prescription");
                          const meta = eventVisualMeta(ev.event_type);
                          const Icon = meta.icon;

                          return (
                            <article
                              key={ev.id}
                              className="relative rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-200 sm:p-5"
                            >
                              <span
                                className={cn(
                                  "absolute -left-[31px] top-5 grid h-5 w-5 place-items-center rounded-full ring-4 ring-claro-background",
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
                                    onClick={() => openSourceDocument(ev)}
                                  >
                                    Open
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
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

          {/* TAB 2: BIOMARKER TRENDS */}
          {activeTab === "biomarkers" ? (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {LABEL_OPTIONS.filter((opt) => opt.value === "all" || (trendCounts[opt.value] ?? 0) > 0).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLabelFilter(opt.value)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition",
                        labelFilter === opt.value
                          ? "bg-claro-ink text-white"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                      )}
                    >
                      <span>{opt.label}</span>
                      <span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", labelFilter === opt.value ? "bg-white/20" : "bg-slate-100")}>
                        {trendCounts[opt.value] ?? 0}
                      </span>
                    </button>
                  ))}
                </div>

                <label className="relative block sm:w-52">
                  <span className="sr-only">Search biomarkers</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-claro-blue"
                    placeholder="Find a test..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </label>
              </div>

              {/* Focused Chart Detail Card on Top */}
              {selectedInsight ? <TrendDetailCard insight={selectedInsight} /> : null}

              {/* Clean Biomarker Cards Grid */}
              {filteredInsights.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10">
                  <EmptyState title="No matching markers" message="Try clearing your search or switching to All." />
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredInsights.map((insight) => {
                    const active = selectedInsight?.id === insight.id;
                    return (
                      <button
                        key={insight.id}
                        type="button"
                        onClick={() => {
                          setSelectedInsightId(insight.id);
                          window.scrollTo({ top: 180, behavior: "smooth" });
                        }}
                        className={cn(
                          "rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-200 hover:shadow-md",
                          active ? "border-claro-blue ring-2 ring-blue-100" : "border-slate-200/80"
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
                              {insight.report_count} reading{insight.report_count === 1 ? "" : "s"}
                              {insight.report_count >= 2 && insight.delta !== null
                                ? ` · ${insight.delta > 0 ? "+" : ""}${formatVal(insight.delta)}`
                                : ""}
                            </p>
                          </div>
                          <MiniSparkline points={insight.graph_points.map((p) => p.value)} label={insight.label} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 3: REPORT HISTORY */}
          {activeTab === "reports" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {reports.length === 0 ? (
                <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-10">
                  <EmptyState title="No analyzed reports yet" message="Analyze a lab report to see your wellness history here." />
                </div>
              ) : (
                reports.map((report) => {
                  const scoreColor =
                    report.health_status === "critical" || report.health_score < 50
                      ? "#e11d48"
                      : report.health_status === "needs_attention" || report.health_score < 80
                        ? "#d97706"
                        : "#059669";
                  const circumference = 2 * Math.PI * 16;
                  const clamped = Math.max(0, Math.min(report.health_score, 100));

                  return (
                    <button
                      key={report.id}
                      type="button"
                      onClick={() =>
                        router.push(
                          report.document_id ? `/reports?document=${report.document_id}` : "/reports"
                        )
                      }
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="line-clamp-2 text-base font-semibold text-claro-ink group-hover:text-claro-blue">
                            {report.document_title}
                          </h3>
                          <p className="mt-1 text-xs text-slate-500">
                            {report.source_date
                              ? formatLocalDate(report.source_date)
                              : report.created_at
                                ? formatLocalDate(report.created_at)
                                : "Date not listed"}
                          </p>
                        </div>

                        <div className="relative grid h-11 w-11 shrink-0 place-items-center">
                          <svg className="absolute inset-0 h-11 w-11 -rotate-90" viewBox="0 0 40 40">
                            <circle cx="20" cy="20" fill="none" r="16" stroke="#e2e8f0" strokeWidth="4" />
                            <circle
                              cx="20"
                              cy="20"
                              fill="none"
                              r="16"
                              stroke={scoreColor}
                              strokeDasharray={circumference}
                              strokeDashoffset={circumference - (clamped / 100) * circumference}
                              strokeLinecap="round"
                              strokeWidth="4"
                            />
                          </svg>
                          <span className="text-xs font-bold text-claro-ink">{report.health_score}</span>
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                        <span className="text-slate-600">
                          {report.biomarker_count} tests · {report.abnormal_biomarker_count} to watch
                        </span>
                        <span className="font-semibold text-claro-blue">Open →</span>
                      </div>
                    </button>
                  );
                })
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

function SummaryStat({
  icon: Icon,
  label,
  value,
  active,
  onClick
}: {
  icon: typeof Activity;
  label: string;
  value: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:border-blue-200",
        active ? "border-claro-blue ring-2 ring-blue-100" : "border-slate-200/80"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <Icon className="h-4 w-4 text-claro-blue" aria-hidden />
      </div>
      <p className="mt-2 text-2xl font-semibold text-claro-ink">{value}</p>
    </button>
  );
}

function TrendDetailCard({ insight }: { insight: TrendInsight }) {
  const points = insight.graph_points;
  const width = 680;
  const height = 210;
  const padX = 36;
  const padY = 28;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || 1;
  const coords = points.map((p, i) => ({
    ...p,
    x: padX + (i / Math.max(points.length - 1, 1)) * (width - padX * 2),
    y: height - padY - ((p.value - min) / spread) * (height - padY * 2)
  }));
  const line = coords.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-claro-ink">{insight.biomarker_name}</h2>
            <TrendBadge label={insight.label} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Latest: <strong className="text-claro-ink">{formatVal(insight.latest_value)} {insight.unit}</strong>
            {insight.report_count >= 2 && insight.delta !== null ? (
              <span>
                {" "}· Change: {insight.delta > 0 ? "+" : ""}
                {formatVal(insight.delta)} {insight.unit} across {insight.report_count} reports
              </span>
            ) : (
              <span> · Add another report later to see a trend line</span>
            )}
          </p>
        </div>
        <CopyQuestionsButton
          questions={insight.doctor_prompts}
          heading={`Questions about my ${insight.biomarker_name}:`}
          label="Copy questions"
        />
      </div>

      {/* Chart */}
      <div className="mt-5 rounded-2xl bg-slate-50 p-4">
        {points.length < 2 ? (
          <p className="py-6 text-center text-sm text-slate-600">
            One reading recorded ({formatVal(insight.latest_value)} {insight.unit} on {formatLocalDate(points[0]?.date)}). Upload a second lab report with {insight.biomarker_name} to unlock the chart.
          </p>
        ) : (
          <svg className="h-auto w-full" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${insight.biomarker_name} trend chart`}>
            <line stroke="#e2e8f0" strokeWidth="1" x1={padX} x2={width - padX} y1={height - padY} y2={height - padY} />
            <polyline fill="none" points={line} stroke="#1f6feb" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" />
            {coords.map((pt, idx) => (
              <g key={`${pt.analysis_id}-${idx}`}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  fill={pt.status === "normal" ? "#22a06b" : "#c2415b"}
                  r="6"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <text fill="#17202a" fontSize="12" fontWeight="600" textAnchor="middle" x={pt.x} y={pt.y - 12}>
                  {formatVal(pt.value)}
                </text>
                <text fill="#64748b" fontSize="11" textAnchor="middle" x={pt.x} y={height - 8}>
                  {formatLocalDate(pt.date)}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>

      {/* Compact Data Table */}
      <div className="mt-4 overflow-x-auto rounded-2xl border border-slate-200/80">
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
            {points.map((pt) => (
              <tr key={`${pt.analysis_id}-${pt.date}`}>
                <td className="px-4 py-2.5 text-slate-600">{formatLocalDate(pt.date)}</td>
                <td className="px-4 py-2.5 font-semibold text-claro-ink">{formatVal(pt.value)} {insight.unit}</td>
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
                <td className="px-4 py-2.5 text-slate-600">{pt.document_title}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl bg-slate-50 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-claro-mint" aria-hidden /> Pattern awareness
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

function formatVal(value: number | null) {
  return value === null ? "n/a" : Number(value).toLocaleString();
}
