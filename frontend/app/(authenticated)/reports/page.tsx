"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileText,
  HeartPulse,
  ListChecks,
  Printer,
  RefreshCw,
  Search,
  Stethoscope,
  Utensils
} from "lucide-react";
import {
  AnalysisProgressCard,
  CopyQuestionsButton,
  QuickVaultUploadButton,
  formatLocalDate,
  type UploadedVaultDoc
} from "@/components/analysis-helpers";
import {
  FormField,
  InlineValidation,
  PageHeader,
  SafetyNotice,
  SectionHeader,
  SegmentedControl,
  StatusBadge,
  SuccessLine
} from "@/components/design-system";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { ApiError, apiGet, apiJson, documentsApi } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type VaultDocument = UploadedVaultDoc;

type Biomarker = {
  id: number;
  name: string;
  code: string;
  value: string;
  unit: string;
  normal_range: string;
  status: string;
  severity: number;
  summary: string;
  explanations: Record<string, string>;
  recommendations: string[];
  sort_order: number;
};

type ReportAnalysisPayload = {
  overall_summary?: string;
  priority_actions?: string[];
  status_counts?: Record<string, number>;
  score_explanation?: string;
  source?: string;
};

type ReportAnalysis = {
  id: number;
  document: number;
  document_title: string;
  status: string;
  health_score: number;
  health_status: string;
  key_findings: string[];
  food_guidance: string[];
  lifestyle_guidance: string[];
  doctor_prompts: string[];
  disclaimer: string;
  safety_review_required: boolean;
  safety_review_notes: string[];
  model_name: string;
  prompt_version: string;
  source_document_reference: string;
  analysis_payload?: ReportAnalysisPayload;
  failure_reason: string;
  completed_at: string | null;
  created_at: string;
  biomarkers: Biomarker[];
};

const explanationLevels = [
  { value: "explain_to_grandma", label: "Grandma" },
  { value: "simple", label: "Simple" },
  { value: "detailed", label: "Detailed" },
  { value: "medical_student", label: "Medical Student" },
  { value: "doctor_mode", label: "Doctor Mode" }
];

const explanationHints: Record<string, string> = {
  explain_to_grandma: "Warm everyday analogies, zero medical jargon.",
  simple: "Plain-language value, reference range, and what it means.",
  detailed: "Context on what is measured and common factors that shift it.",
  medical_student: "Physiological context, differentials, and confirmatory tests.",
  doctor_mode: "Concise telegraphic clinical summary for clinician review."
};

const REPORT_PROGRESS_STEPS = [
  "Reading PDF pages and lab tables",
  "Extracting every biomarker and reference range",
  "Writing plain-English summary & doctor questions"
];

const inputClass =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function ReportsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const markersSectionRef = useRef<HTMLElement | null>(null);
  const resultPaneRef = useRef<HTMLDivElement | null>(null);
  const [highlightResult, setHighlightResult] = useState(false);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [analyses, setAnalyses] = useState<ReportAnalysis[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [expandedMarker, setExpandedMarker] = useState<number | null>(null);
  const [markerQuery, setMarkerQuery] = useState("");
  const [markerFilter, setMarkerFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState<"priority" | "report">("priority");
  const [explanationLevel, setExplanationLevel] = useState("simple");
  const [status, setStatus] = useState<"idle" | "loading" | "analyzing" | "saved" | "error">("loading");
  const [message, setMessage] = useState("");

  const completedAnalyses = useMemo(
    () => analyses.filter((item) => item.status === "completed"),
    [analyses]
  );

  const selected = useMemo(
    () => analyses.find((analysis) => analysis.id === selectedId) ?? completedAnalyses[0] ?? analyses[0] ?? null,
    [analyses, completedAnalyses, selectedId]
  );

  const labReports = useMemo(
    () => documents.filter((document) => document.document_type === "lab_report"),
    [documents]
  );

  const existingAnalysisForSelectedDoc = useMemo(() => {
    if (!documentId) return null;
    return analyses.find((a) => a.document === Number(documentId) && a.status === "completed") ?? null;
  }, [analyses, documentId]);

  const statusCounts = useMemo(() => {
    const markers = selected?.biomarkers ?? [];
    const counts = { all: markers.length, abnormal: 0, high: 0, low: 0, critical: 0, normal: 0 };
    for (const marker of markers) {
      if (marker.status === "normal") counts.normal += 1;
      else if (marker.status === "high") {
        counts.high += 1;
        counts.abnormal += 1;
      } else if (marker.status === "low") {
        counts.low += 1;
        counts.abnormal += 1;
      } else if (marker.status === "critical") {
        counts.critical += 1;
        counts.abnormal += 1;
      }
    }
    return counts;
  }, [selected]);

  const filteredMarkers = useMemo(() => {
    const normalizedQuery = markerQuery.trim().toLowerCase();
    const list = (selected?.biomarkers ?? []).filter((marker) => {
      const matchesQuery =
        !normalizedQuery ||
        [marker.name, marker.code, marker.status, marker.summary]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery);
      const matchesFilter =
        markerFilter === "all" ||
        (markerFilter === "abnormal" && marker.status !== "normal" && marker.status !== "unknown") ||
        (markerFilter === "critical" && (marker.status === "critical" || marker.severity >= 3)) ||
        marker.status === markerFilter;
      return matchesQuery && matchesFilter;
    });

    if (sortOrder === "report") {
      return [...list].sort((a, b) => a.sort_order - b.sort_order);
    }
    return [...list].sort((a, b) => b.severity - a.severity || a.name.localeCompare(b.name));
  }, [markerFilter, markerQuery, selected, sortOrder]);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setStatus("idle");
      return;
    }
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  function pickDefaultExpandedMarker(analysis: ReportAnalysis | null) {
    if (!analysis || !analysis.biomarkers.length) return null;
    const firstAbnormal = [...analysis.biomarkers]
      .sort((a, b) => b.severity - a.severity)
      .find((m) => m.status !== "normal");
    return firstAbnormal?.id ?? analysis.biomarkers[0].id;
  }

  async function loadWorkspace() {
    setStatus("loading");
    setMessage("");
    try {
      const [documentData, analysisData] = await Promise.all([
        documentsApi.list<VaultDocument[]>(token),
        apiGet<ReportAnalysis[]>("/report-analyses/", token)
      ]);
      const queryDocumentId =
        typeof window === "undefined"
          ? ""
          : new URLSearchParams(window.location.search).get("document") ?? "";
      setDocuments(documentData);
      setAnalyses(analysisData);

      const matchingAnalysis = queryDocumentId
        ? analysisData.find((item) => item.document === Number(queryDocumentId) && item.status === "completed")
        : null;
      const initialSelected =
        matchingAnalysis ?? analysisData.find((item) => item.status === "completed") ?? analysisData[0] ?? null;

      setSelectedId(initialSelected?.id ?? null);
      setExpandedMarker(pickDefaultExpandedMarker(initialSelected));
      setDocumentId(
        (current) =>
          queryDocumentId ||
          current ||
          documentData.find((item) => item.document_type === "lab_report")?.id.toString() ||
          ""
      );
      setStatus("idle");
    } catch {
      setStatus("error");
      setMessage("Could not load reports. Check your session and try again.");
    }
  }

  async function runAnalysis(event?: FormEvent<HTMLFormElement>, overrideDocId?: string) {
    event?.preventDefault();
    const targetDocId = overrideDocId ?? documentId;
    if (!targetDocId) {
      setStatus("error");
      setMessage("Choose or upload a lab report first.");
      return;
    }

    setStatus("analyzing");
    setMessage("");

    try {
      const analysis = await apiJson<ReportAnalysis>("/report-analyses/", {
        method: "POST",
        token,
        body: { document_id: Number(targetDocId) }
      });
      setSelectedId(analysis.id);
      setAnalyses((current) => [analysis, ...current.filter((item) => item.id !== analysis.id)]);
      setMarkerFilter("all");
      setMarkerQuery("");
      setExpandedMarker(pickDefaultExpandedMarker(analysis));
      setStatus("saved");
      setMessage("Report analyzed successfully.");
    } catch (error) {
      setStatus("error");
      const detail =
        error instanceof ApiError &&
        error.details &&
        typeof error.details === "object" &&
        "detail" in error.details &&
        typeof (error.details as { detail?: unknown }).detail === "string"
          ? (error.details as { detail: string }).detail
          : null;
      setMessage(detail || "Analysis failed. Confirm this is a readable lab report PDF or image and try again.");
    }
  }

  function openAnalysisResult(analysis: ReportAnalysis) {
    setSelectedId(analysis.id);
    setMarkerFilter("all");
    setMarkerQuery("");
    setExpandedMarker(pickDefaultExpandedMarker(analysis));
    setHighlightResult(true);
    window.setTimeout(() => {
      if (resultPaneRef.current) {
        resultPaneRef.current.scrollTo({ top: 0, behavior: "smooth" });
        resultPaneRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
    window.setTimeout(() => setHighlightResult(false), 1400);
  }

  function jumpToMarkerFilter(nextFilter: string) {
    setMarkerFilter(nextFilter);
    markersSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (!isReady || status === "loading") {
    return (
      <main className="min-h-screen bg-claro-background p-6">
        <LoadingState title="Loading report intelligence" />
      </main>
    );
  }

  if (!isSignedIn) {
    return (
      <main className="min-h-screen bg-claro-background p-6">
        <UnauthorizedState
          action={
            <button className="min-h-11 rounded-md bg-claro-blue px-4 text-sm font-semibold text-white" type="button" onClick={() => router.push("/signin")}>
              Sign in
            </button>
          }
        />
      </main>
    );
  }

  const overallSummary =
    selected?.analysis_payload?.overall_summary ||
    (selected
      ? `${statusCounts.normal} of ${statusCounts.all} markers look within normal range.${
          statusCounts.abnormal ? ` ${statusCounts.abnormal} marker(s) are outside typical limits and worth discussing with your doctor.` : ""
        }`
      : "");
  const priorityActions = selected?.analysis_payload?.priority_actions?.length
    ? selected.analysis_payload.priority_actions
    : (selected?.doctor_prompts ?? []).slice(0, 3);
  const scoreExplanation =
    selected?.analysis_payload?.score_explanation ||
    `Based on ${statusCounts.all} extracted markers (${statusCounts.normal} normal, ${statusCounts.abnormal} needing attention).`;

  return (
    <main className="min-h-screen bg-claro-background">
      <PageHeader
        eyebrow="AI Report Analysis"
        title="Understand Your Lab Reports Clearly"
        description="Upload a report or pick one from your vault to get a calm plain-English summary, abnormal values first, and specific questions for your doctor."
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {selected && selected.status === "completed" ? (
              <button
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" aria-hidden />
                Print summary
              </button>
            ) : null}
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={loadWorkspace}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              Refresh
            </button>
          </div>
        }
        notice={
          <SafetyNotice>
            MedClaro explains findings and prepares doctor questions. It does not
            diagnose, prescribe, or replace qualified medical care.
          </SafetyNotice>
        }
      />

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:px-8 print:block">
        <aside className="space-y-5 lg:sticky lg:top-6 print:hidden">
          <form className="rounded-md border border-claro-border bg-white p-5 shadow-panel" onSubmit={runAnalysis}>
            <SectionHeader
              icon={ClipboardList}
              title="Analyze a Report"
              description="Pick a lab report from your vault or upload a new file directly."
            />
            <div className="mt-4 space-y-3">
              <QuickVaultUploadButton
                documentType="lab_report"
                label="Upload new lab report (PDF / image)"
                token={token}
                disabled={status === "analyzing"}
                onUploaded={(uploaded) => {
                  setDocuments((current) => [uploaded, ...current.filter((item) => item.id !== uploaded.id)]);
                  setDocumentId(String(uploaded.id));
                  setStatus("saved");
                  setMessage(`Uploaded "${uploaded.title}". Click Analyze report to run AI extraction.`);
                }}
                onError={(err) => {
                  setStatus("error");
                  setMessage(err);
                }}
              />

              <div className="pt-1">
                <FormField label="Or choose from Medical Vault">
                  <select className={inputClass} value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
                    <option value="">Select a lab report</option>
                    {labReports.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.title}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              {existingAnalysisForSelectedDoc ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-claro-mint" aria-hidden />
                    {selected?.id === existingAnalysisForSelectedDoc.id ? "Currently viewing" : "Already analyzed"}
                  </span>
                  <button
                    className="rounded px-2 py-1 font-semibold text-emerald-900 underline transition hover:bg-emerald-100"
                    type="button"
                    onClick={() => openAnalysisResult(existingAnalysisForSelectedDoc)}
                  >
                    View result
                  </button>
                </div>
              ) : null}

              <button
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-70"
                type="submit"
                disabled={status === "analyzing" || !documentId}
              >
                <BrainCircuit className="h-4 w-4" aria-hidden />
                {status === "analyzing"
                  ? "Analyzing..."
                  : existingAnalysisForSelectedDoc
                    ? "Re-analyze report"
                    : "Analyze report"}
              </button>

              {status === "analyzing" ? (
                <AnalysisProgressCard steps={REPORT_PROGRESS_STEPS} title="Reading your lab report..." />
              ) : null}
              {status === "error" ? <InlineValidation>{message}</InlineValidation> : null}
              {status === "saved" && message ? <SuccessLine>{message}</SuccessLine> : null}
            </div>
          </form>

          <section className="rounded-md border border-claro-border bg-white p-5 shadow-panel">
            <SectionHeader icon={FileText} title="Report History" description={`${analyses.length} saved analyses`} />
            <div className="mt-4 max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
              {analyses.length === 0 ? (
                <EmptyState title="No analyses yet" message="Upload a lab report above to get started." />
              ) : (
                analyses.map((analysis) => {
                  const isFailed = analysis.status === "failed";
                  return (
                    <button
                      className={cn(
                        "w-full rounded-md border p-3 text-left transition",
                        selected?.id === analysis.id ? "border-claro-blue bg-blue-50" : "border-claro-border bg-white hover:bg-slate-50"
                      )}
                      key={analysis.id}
                      type="button"
                      onClick={() => {
                        setDocumentId(String(analysis.document));
                        openAnalysisResult(analysis);
                      }}
                    >
                      <span className="block truncate font-semibold text-claro-ink">{analysis.document_title}</span>
                      <span className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-600">
                        <span>{isFailed ? "Needs retry" : `Score ${analysis.health_score}/100`}</span>
                        <ReportStatusBadge status={isFailed ? "failed" : analysis.health_status} />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </aside>

        {!selected ? (
          <section className="rounded-md border border-claro-border bg-white p-8 shadow-panel">
            <EmptyState
              title="Ready to analyze your first lab report"
              message="Upload a PDF or photo of your lab report on the left to see a plain-English summary, visual ranges, and doctor questions."
            />
          </section>
        ) : selected.status === "failed" ? (
          <section className="space-y-4">
            <SafetyNotice title="This report could not be analyzed" tone="risk">
              <p>{selected.failure_reason || "An unexpected error occurred while parsing this file."}</p>
              <button
                className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-md bg-claro-blue px-4 text-sm font-semibold text-white"
                type="button"
                onClick={() => runAnalysis(undefined, String(selected.document))}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Retry analysis
              </button>
            </SafetyNotice>
          </section>
        ) : (
          <div
            ref={resultPaneRef}
            className="space-y-6 lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto lg:pr-2 print:max-h-none print:overflow-visible"
          >
            {/* Hero Plain-English Summary */}
            <section
              className={cn(
                "rounded-md border bg-white p-6 shadow-panel transition",
                highlightResult ? "border-claro-blue ring-2 ring-blue-200" : "border-claro-border"
              )}
            >
              <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ReportStatusBadge status={selected.health_status} />
                    <span className="text-xs font-medium text-slate-500">
                      {selected.source_document_reference}
                      {selected.completed_at ? ` · Analyzed ${formatLocalDate(selected.completed_at)}` : ""}
                    </span>
                  </div>
                  <h2 className="mt-2 text-2xl font-semibold text-claro-ink">{selected.document_title}</h2>
                  <p className="mt-3 max-w-2xl text-base leading-7 text-slate-700">{overallSummary}</p>
                  <p className="mt-2 text-xs text-slate-500">{scoreExplanation}</p>
                </div>
                <div className="shrink-0">
                  <HealthScoreGauge score={selected.health_score} status={selected.health_status} />
                </div>
              </div>

              {/* Quick clickable status pills */}
              <div className="mt-5 flex flex-wrap gap-2 border-t border-claro-border pt-4">
                <CountPill
                  label="All markers"
                  count={statusCounts.all}
                  active={markerFilter === "all"}
                  tone="neutral"
                  onClick={() => jumpToMarkerFilter("all")}
                />
                {statusCounts.critical > 0 ? (
                  <CountPill
                    label="Critical"
                    count={statusCounts.critical}
                    active={markerFilter === "critical"}
                    tone="critical"
                    onClick={() => jumpToMarkerFilter("critical")}
                  />
                ) : null}
                <CountPill
                  label="High"
                  count={statusCounts.high}
                  active={markerFilter === "high"}
                  tone="risk"
                  onClick={() => jumpToMarkerFilter("high")}
                />
                <CountPill
                  label="Low"
                  count={statusCounts.low}
                  active={markerFilter === "low"}
                  tone="attention"
                  onClick={() => jumpToMarkerFilter("low")}
                />
                <CountPill
                  label="Normal"
                  count={statusCounts.normal}
                  active={markerFilter === "normal"}
                  tone="success"
                  onClick={() => jumpToMarkerFilter("normal")}
                />
              </div>
            </section>

            {/* Top Next Steps */}
            {priorityActions.length > 0 ? (
              <section className="rounded-md border border-blue-200 bg-blue-50/70 p-5">
                <div className="flex items-center gap-2 text-claro-ink">
                  <ListChecks className="h-5 w-5 text-claro-blue" aria-hidden />
                  <h3 className="text-lg font-semibold">Top Next Steps</h3>
                </div>
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-slate-800">
                  {priorityActions.map((action, idx) => (
                    <li key={idx}>{action}</li>
                  ))}
                </ol>
              </section>
            ) : null}

            {/* Structured Guidance Grid */}
            <div className="grid gap-5 lg:grid-cols-2">
              <InfoList
                title="Key Findings"
                icon={<AlertTriangle className="h-4 w-4 text-claro-amber" aria-hidden />}
                items={selected.key_findings}
              />
              <InfoList
                title="Questions for Your Doctor"
                icon={<Stethoscope className="h-4 w-4 text-claro-blue" aria-hidden />}
                items={selected.doctor_prompts}
                action={
                  <CopyQuestionsButton
                    questions={selected.doctor_prompts}
                    heading={`Doctor questions for ${selected.document_title}:`}
                  />
                }
              />
              <InfoList
                title="Food Guidance"
                icon={<Utensils className="h-4 w-4 text-claro-mint" aria-hidden />}
                items={selected.food_guidance}
              />
              <InfoList
                title="Lifestyle Guidance"
                icon={<HeartPulse className="h-4 w-4 text-claro-blue" aria-hidden />}
                items={selected.lifestyle_guidance}
              />
            </div>

            {/* Biomarker Explorer */}
            <section ref={markersSectionRef} className="scroll-mt-6 rounded-md border border-claro-border bg-white p-5 shadow-panel">
              <div className="space-y-3">
                <SectionHeader
                  icon={BrainCircuit}
                  title="Biomarker Breakdown"
                  description="Abnormal values appear first. Click any marker to view explanations and a visual reference range."
                />
                <div className="flex flex-col gap-2 pt-1">
                  <SegmentedControl
                    label="Explanation depth"
                    options={explanationLevels}
                    value={explanationLevel}
                    onChange={setExplanationLevel}
                  />
                  <p className="text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">
                      {explanationLevels.find((l) => l.value === explanationLevel)?.label}:
                    </span>{" "}
                    {explanationHints[explanationLevel]}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_160px]">
                <label className="relative block">
                  <span className="sr-only">Search biomarkers</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    className={`${inputClass} pl-9`}
                    placeholder="Search markers (e.g. LDL, HbA1c)"
                    value={markerQuery}
                    onChange={(event) => setMarkerQuery(event.target.value)}
                  />
                </label>
                <select className={inputClass} value={markerFilter} onChange={(event) => setMarkerFilter(event.target.value)} aria-label="Biomarker filter">
                  <option value="all">All ({statusCounts.all})</option>
                  <option value="abnormal">Abnormal ({statusCounts.abnormal})</option>
                  <option value="high">High ({statusCounts.high})</option>
                  <option value="low">Low ({statusCounts.low})</option>
                  <option value="critical">Critical ({statusCounts.critical})</option>
                  <option value="normal">Normal ({statusCounts.normal})</option>
                </select>
                <select
                  className={inputClass}
                  value={sortOrder}
                  onChange={(event) => setSortOrder(event.target.value as "priority" | "report")}
                  aria-label="Sort biomarkers"
                >
                  <option value="priority">Abnormal first</option>
                  <option value="report">Report order</option>
                </select>
              </div>

              <BiomarkerAccordion
                biomarkers={filteredMarkers}
                expandedId={expandedMarker}
                explanationLevel={explanationLevel}
                onToggle={(id) => setExpandedMarker(expandedMarker === id ? null : id)}
              />
            </section>

            {/* Calm footer disclaimer + collapsible technical metadata */}
            <div className="space-y-3 rounded-md bg-claro-muted p-4 text-sm leading-6 text-slate-600">
              <p>{selected.disclaimer}</p>
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer font-semibold text-slate-600 hover:text-claro-ink">
                  Analysis details &amp; safety notes
                </summary>
                <div className="mt-2 space-y-1">
                  <p>Model: {selected.model_name} · Prompt: {selected.prompt_version}</p>
                  {selected.safety_review_notes.length ? (
                    <ul className="list-disc space-y-1 pl-5">
                      {selected.safety_review_notes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </details>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

function HealthScoreGauge({ score, status }: { score: number; status: string }) {
  const stroke = 2 * Math.PI * 34;
  const clamped = Math.max(0, Math.min(score, 100));
  const offset = stroke - (clamped / 100) * stroke;
  const ringColor =
    status === "critical" || clamped < 50
      ? "#e11d48"
      : status === "needs_attention" || clamped < 80
        ? "#d97706"
        : "#059669";

  return (
    <div className="flex flex-col items-center">
      <div className="relative grid h-24 w-24 place-items-center" role="img" aria-label={`Health score ${score} out of 100`}>
        <svg className="absolute inset-0 h-24 w-24 -rotate-90" viewBox="0 0 80 80">
          <circle cx="40" cy="40" fill="none" r="34" stroke="#e2e8f0" strokeWidth="8" />
          <circle
            cx="40"
            cy="40"
            fill="none"
            r="34"
            stroke={ringColor}
            strokeDasharray={stroke}
            strokeDashoffset={offset}
            strokeLinecap="round"
            strokeWidth="8"
          />
        </svg>
        <span className="text-2xl font-semibold text-claro-ink">{score}</span>
      </div>
      <span className="mt-1 text-xs font-medium text-slate-500">Wellness score</span>
    </div>
  );
}

function CountPill({
  label,
  count,
  active,
  tone,
  onClick
}: {
  label: string;
  count: number;
  active: boolean;
  tone: "neutral" | "success" | "attention" | "risk" | "critical";
  onClick: () => void;
}) {
  const activeClasses = {
    neutral: "bg-slate-800 text-white border-slate-800",
    success: "bg-claro-mint text-white border-claro-mint",
    attention: "bg-amber-600 text-white border-amber-600",
    risk: "bg-rose-600 text-white border-rose-600",
    critical: "bg-red-700 text-white border-red-700"
  }[tone];

  return (
    <button
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition",
        active ? activeClasses : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      )}
      type="button"
      onClick={onClick}
    >
      <span>{label}</span>
      <span className={cn("rounded-full px-1.5 py-0.5 text-[11px]", active ? "bg-white/20" : "bg-slate-100")}>
        {count}
      </span>
    </button>
  );
}

function ReferenceRangeBar({ valueStr, rangeStr, status }: { valueStr: string; rangeStr: string; status: string }) {
  const parsed = parseNumericRange(valueStr, rangeStr);
  if (!parsed) return null;

  const { percent, minLabel, maxLabel } = parsed;
  const dotColor =
    status === "normal"
      ? "bg-claro-mint"
      : status === "critical"
        ? "bg-red-700"
        : status === "low" || status === "high"
          ? "bg-rose-600"
          : "bg-amber-500";

  return (
    <div className="mt-3">
      <div className="relative h-2 w-full rounded-full bg-slate-200">
        <div
          className="absolute inset-y-0 rounded-full bg-emerald-200"
          style={{ left: `${parsed.normalStartPct}%`, width: `${parsed.normalWidthPct}%` }}
        />
        <span
          className={cn("absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow", dotColor)}
          style={{ left: `${percent}%` }}
          title={`Your result: ${valueStr}`}
        />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
        <span>{minLabel}</span>
        <span>Normal zone</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  );
}

function BiomarkerAccordion({
  biomarkers,
  expandedId,
  explanationLevel,
  onToggle
}: {
  biomarkers: Biomarker[];
  expandedId: number | null;
  explanationLevel: string;
  onToggle: (id: number) => void;
}) {
  return (
    <div className="mt-5 max-h-[540px] space-y-3 overflow-y-auto pr-1 print:max-h-none print:overflow-visible">
      {biomarkers.length === 0 ? (
        <EmptyState title="No matching biomarkers" message="Try clearing your search or choosing 'All' markers." />
      ) : (
        biomarkers.map((marker) => {
          const isExpanded = expandedId === marker.id;
          const isAbnormal = marker.status !== "normal" && marker.status !== "unknown";
          return (
            <article
              className={cn(
                "rounded-md border transition",
                isAbnormal ? "border-rose-200 bg-rose-50/20" : "border-claro-border bg-white"
              )}
              key={marker.id}
            >
              <button
                className="flex w-full items-start justify-between gap-4 p-4 text-left"
                type="button"
                aria-expanded={isExpanded}
                onClick={() => onToggle(marker.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-claro-ink">{marker.name}</span>
                    {marker.code ? <span className="text-xs font-medium text-slate-400">({marker.code})</span> : null}
                    <BiomarkerStatusBadge status={marker.status} severity={marker.severity} />
                  </span>
                  <span className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span className={cn("font-semibold", isAbnormal ? "text-claro-rose" : "text-slate-900")}>
                      {marker.value} {marker.unit}
                    </span>
                    <span className="text-xs text-slate-500">
                      Expected: {marker.normal_range || "not listed"}
                    </span>
                  </span>
                </span>
                <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-slate-500 transition", isExpanded && "rotate-180")} aria-hidden />
              </button>
              {isExpanded ? (
                <div className="border-t border-claro-border bg-white p-4">
                  <ReferenceRangeBar valueStr={marker.value} rangeStr={marker.normal_range} status={marker.status} />
                  {marker.summary ? <p className="mt-3 text-sm leading-6 text-slate-700">{marker.summary}</p> : null}
                  <div className="mt-3 rounded-md bg-claro-muted p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {explanationLevels.find((level) => level.value === explanationLevel)?.label ?? "Explanation"}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-800">
                      {marker.explanations[explanationLevel] ?? marker.explanations.simple ?? marker.summary}
                    </p>
                  </div>
                  {marker.recommendations.length ? (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Practical ideas</p>
                      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700">
                        {marker.recommendations.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })
      )}
    </div>
  );
}

function InfoList({
  title,
  items,
  icon,
  action
}: {
  title: string;
  items: string[];
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="rounded-md border border-claro-border bg-white p-5 shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="font-semibold text-claro-ink">{title}</h3>
        </div>
        {action}
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No items generated for this section.</p>
      ) : (
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ReportStatusBadge({ status }: { status: string }) {
  return <StatusBadge tone={statusTone(status)}>{status.replaceAll("_", " ")}</StatusBadge>;
}

function BiomarkerStatusBadge({ status, severity }: { status: string; severity: number }) {
  const tone = severity >= 4 || status === "critical" ? "critical" : statusTone(status);
  return <StatusBadge tone={tone}>{status.replaceAll("_", " ")}</StatusBadge>;
}

function statusTone(status: string): "neutral" | "info" | "success" | "attention" | "risk" | "critical" {
  if (status === "critical" || status === "failed") return "critical";
  if (status === "needs_attention" || status === "borderline" || status === "low") return "attention";
  if (status === "worsening" || status === "high") return "risk";
  if (status === "normal" || status === "good" || status === "stable") return "success";
  return "neutral";
}

function parseNumericRange(valueStr: string, rangeStr: string) {
  const valMatch = String(valueStr).replaceAll(",", "").match(/-?\d+(\.\d+)?/);
  if (!valMatch || !rangeStr) return null;
  const val = Number(valMatch[0]);
  const cleanRange = String(rangeStr).replaceAll(",", "").trim();

  // Pattern: "13.0 - 17.0"
  const band = cleanRange.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (band) {
    const low = Number(band[1]);
    const high = Number(band[2]);
    if (high <= low) return null;
    const span = high - low;
    const min = low - span * 0.4;
    const max = high + span * 0.4;
    const toPct = (n: number) => Math.max(2, Math.min(98, ((n - min) / (max - min)) * 100));
    return {
      percent: toPct(val),
      normalStartPct: toPct(low),
      normalWidthPct: Math.max(10, toPct(high) - toPct(low)),
      minLabel: `${low}`,
      maxLabel: `${high}`
    };
  }

  // Pattern: "< 100" or "<= 100"
  const upper = cleanRange.match(/^<=?\s*(-?\d+(?:\.\d+)?)/);
  if (upper) {
    const high = Number(upper[1]);
    if (high <= 0) return null;
    const max = high * 1.8;
    const toPct = (n: number) => Math.max(2, Math.min(98, (n / max) * 100));
    return {
      percent: toPct(val),
      normalStartPct: 0,
      normalWidthPct: toPct(high),
      minLabel: "0",
      maxLabel: `Target < ${high}`
    };
  }

  // Pattern: "> 40" or ">= 40"
  const lower = cleanRange.match(/^>=?\s*(-?\d+(?:\.\d+)?)/);
  if (lower) {
    const low = Number(lower[1]);
    if (low <= 0) return null;
    const max = low * 2.2;
    const toPct = (n: number) => Math.max(2, Math.min(98, (n / max) * 100));
    return {
      percent: toPct(val),
      normalStartPct: toPct(low),
      normalWidthPct: 100 - toPct(low),
      minLabel: `Target > ${low}`,
      maxLabel: `${Math.round(max)}`
    };
  }

  return null;
}
