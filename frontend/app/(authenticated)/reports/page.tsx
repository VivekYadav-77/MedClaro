"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Eye,
  FileText,
  HeartPulse,
  MoreHorizontal,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Upload,
  Utensils
} from "lucide-react";
import {
  AnalysisProgressCard,
  CopyQuestionsButton,
  DocumentPreviewDrawer,
  ReadAloudButton,
  formatLocalDate,
  useStoredState,
  type UploadedVaultDoc
} from "@/components/analysis-helpers";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { ApiError, apiGet, apiJson, documentsApi } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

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
};

type ReportAnalysis = {
  id: number;
  document: number;
  document_title: string;
  source_date?: string | null;
  status: string;
  system_freshness?: string;
  user_lifecycle?: { status: string; reason?: string; updated_at?: string } | null;
  effective_status?: string;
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

type ResultTab = "overview" | "results" | "habits" | "questions";

const EXPLANATION_LEVELS = [
  { value: "explain_to_grandma", label: "Grandma", hint: "Everyday analogies, zero jargon." },
  { value: "simple", label: "Simple", hint: "Clear plain-language takeaway." },
  { value: "detailed", label: "Detailed", hint: "What it measures & common factors." },
  { value: "medical_student", label: "Study", hint: "Deeper physiology & differentials." },
  { value: "doctor_mode", label: "Doctor", hint: "Short clinical summary." }
];

const REPORT_PROGRESS_STEPS = [
  "Reading your lab report pages",
  "Pulling every test value and normal range",
  "Writing your plain-English summary & questions"
];

export default function ReportsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<UploadedVaultDoc[]>([]);
  const [analyses, setAnalyses] = useState<ReportAnalysis[]>([]);
  // null = Library View ("All Reports"), number = Focused Reading View
  const [activeDocId, setActiveDocId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [markerQuery, setMarkerQuery] = useState("");
  const [markerFilter, setMarkerFilter] = useState("all");
  const [expandedMarker, setExpandedMarker] = useState<number | null>(null);
  const [explanationLevel, setExplanationLevel] = useStoredState("medclaro:report_level", "simple");
  const [analyzingDocId, setAnalyzingDocId] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDraggingPage, setIsDraggingPage] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [updatingLifecycle, setUpdatingLifecycle] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(true);

  const labReports = useMemo(
    () => documents.filter((doc) => doc.document_type === "lab_report"),
    [documents]
  );

  const latestAnalysisByDoc = useMemo(() => {
    const map = new Map<number, ReportAnalysis>();
    for (const analysis of analyses) {
      const existing = map.get(analysis.document);
      if (!existing || (existing.status !== "completed" && analysis.status === "completed")) {
        map.set(analysis.document, analysis);
      }
    }
    return map;
  }, [analyses]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return labReports;
    return labReports.filter((doc) =>
      [doc.title, doc.original_filename ?? "", doc.source_date ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [labReports, searchQuery]);

  const activeDoc = useMemo(
    () => (activeDocId !== null ? labReports.find((d) => d.id === activeDocId) ?? null : null),
    [labReports, activeDocId]
  );

  const selected = useMemo(
    () => (activeDocId !== null ? latestAnalysisByDoc.get(activeDocId) ?? null : null),
    [activeDocId, latestAnalysisByDoc]
  );

  const statusCounts = useMemo(() => {
    const markers = selected?.status === "completed" ? selected.biomarkers : [];
    const counts = { all: markers.length, abnormal: 0, high: 0, low: 0, critical: 0, normal: 0 };
    for (const m of markers) {
      if (m.status === "normal") counts.normal += 1;
      else if (m.status === "high") {
        counts.high += 1;
        counts.abnormal += 1;
      } else if (m.status === "low") {
        counts.low += 1;
        counts.abnormal += 1;
      } else if (m.status === "critical") {
        counts.critical += 1;
        counts.abnormal += 1;
      }
    }
    return counts;
  }, [selected]);

  const filteredMarkers = useMemo(() => {
    if (!selected || selected.status !== "completed") return [];
    const q = markerQuery.trim().toLowerCase();
    return [...selected.biomarkers]
      .filter((m) => {
        const matchesQ = !q || [m.name, m.code, m.summary].join(" ").toLowerCase().includes(q);
        const matchesF =
          markerFilter === "all" ||
          (markerFilter === "abnormal" && m.status !== "normal" && m.status !== "unknown") ||
          (markerFilter === "critical" && (m.status === "critical" || m.severity >= 3)) ||
          m.status === markerFilter;
        return matchesQ && matchesF;
      })
      .sort((a, b) => b.severity - a.severity || a.name.localeCompare(b.name));
  }, [markerFilter, markerQuery, selected]);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  async function loadWorkspace() {
    setLoading(true);
    setErrorMsg("");
    try {
      const [docs, list] = await Promise.all([
        documentsApi.list<UploadedVaultDoc[]>(token),
        apiGet<ReportAnalysis[]>("/report-analyses/", token)
      ]);
      setDocuments(docs);
      setAnalyses(list);

      const queryDoc =
        typeof window === "undefined"
          ? ""
          : new URLSearchParams(window.location.search).get("document") ?? "";
      if (queryDoc && docs.some((d) => d.id === Number(queryDoc) && d.document_type === "lab_report")) {
        setActiveDocId(Number(queryDoc));
      }
    } catch {
      setErrorMsg("Could not load your lab reports. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }

  function openReport(docId: number) {
    setActiveDocId(docId);
    setActiveTab("overview");
    setMarkerFilter("all");
    setMarkerQuery("");
    setMoreMenuOpen(false);
    setErrorMsg("");
    setSuccessMsg("");
    const analysis = latestAnalysisByDoc.get(docId);
    if (analysis?.status === "completed") {
      const firstOff = [...analysis.biomarkers]
        .sort((a, b) => b.severity - a.severity)
        .find((m) => m.status !== "normal");
      setExpandedMarker(firstOff?.id ?? analysis.biomarkers[0]?.id ?? null);
    } else {
      setExpandedMarker(null);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleFileUpload(file: File | undefined | null) {
    if (!file || uploading || analyzingDocId !== null) return;
    const cleanTitle = file.name.replace(/\.[^/.]+$/, "").replaceAll("_", " ").replaceAll("-", " ").trim();
    const form = new FormData();
    form.append("title", cleanTitle || file.name);
    form.append("document_type", "lab_report");
    form.append("file", file);

    setUploading(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const uploaded = await documentsApi.upload<UploadedVaultDoc>(form, token);
      setDocuments((curr) => [uploaded, ...curr.filter((d) => d.id !== uploaded.id)]);
      setActiveDocId(uploaded.id);
      setUploading(false);
      await runAnalysis(uploaded.id);
    } catch {
      setUploading(false);
      setErrorMsg("Upload failed. Please use a PDF, image (PNG/JPG/WEBP), or DOCX under 20 MB.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function runAnalysis(targetDocId: number) {
    setActiveDocId(targetDocId);
    setAnalyzingDocId(targetDocId);
    setMoreMenuOpen(false);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const analysis = await apiJson<ReportAnalysis>("/report-analyses/", {
        method: "POST",
        token,
        body: { document_id: targetDocId }
      });
      setAnalyses((curr) => [analysis, ...curr.filter((a) => a.id !== analysis.id)]);
      setActiveTab("overview");
      setMarkerFilter("all");
      setMarkerQuery("");
      const firstOff = [...analysis.biomarkers]
        .sort((a, b) => b.severity - a.severity)
        .find((m) => m.status !== "normal");
      setExpandedMarker(firstOff?.id ?? analysis.biomarkers[0]?.id ?? null);
      setSuccessMsg("Report ready! Here is your plain-English summary.");
    } catch (error) {
      const detail =
        error instanceof ApiError &&
        error.details &&
        typeof error.details === "object" &&
        "detail" in error.details &&
        typeof (error.details as { detail?: unknown }).detail === "string"
          ? (error.details as { detail: string }).detail
          : null;
      setErrorMsg(detail || "We could not read this report. Try a clearer PDF or photo.");
    } finally {
      setAnalyzingDocId(null);
    }
  }

  async function updateReportLifecycle(analysisId: number, newStatus: string) {
    setUpdatingLifecycle(true);
    setErrorMsg("");
    try {
      const updated = await apiJson<ReportAnalysis>(`/report-analyses/${analysisId}/lifecycle/`, {
        method: "POST",
        token,
        body: { status: newStatus }
      });
      setAnalyses((curr) => curr.map((a) => (a.id === updated.id ? updated : a)));
      setSuccessMsg(
        newStatus === "current"
          ? "Report marked as current."
          : newStatus === "superseded"
            ? "Marked as replaced by a newer report (kept for trend charts)."
            : "Report archived (kept in trend history)."
      );
    } catch {
      setErrorMsg("Could not update report status. Please try again.");
    } finally {
      setUpdatingLifecycle(false);
    }
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your lab reports" />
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

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      className="sr-only"
      type="file"
      accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
      onChange={(event) => handleFileUpload(event.target.files?.[0])}
    />
  );

  // ---------- VIEW A: CALM LIBRARY VIEW ("All Lab Reports") ----------
  if (!activeDoc) {
    return (
      <div
        className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingPage(true);
        }}
        onDragLeave={() => setIsDraggingPage(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingPage(false);
          handleFileUpload(e.dataTransfer.files?.[0]);
        }}
      >
        {hiddenFileInput}

        {isDraggingPage ? (
          <div className="fixed inset-0 z-50 grid place-items-center bg-blue-950/30 backdrop-blur-sm">
            <div className="rounded-3xl border-2 border-dashed border-claro-blue bg-white px-12 py-10 text-center shadow-2xl">
              <Upload className="mx-auto h-10 w-10 text-claro-blue" aria-hidden />
              <p className="mt-3 text-lg font-semibold text-claro-ink">Drop your lab report to analyze</p>
              <p className="mt-1 text-sm text-slate-500">PDF, image, or DOCX</p>
            </div>
          </div>
        ) : null}

        {/* Warm, simple header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-claro-mint">Lab Reports</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
              Understand your test results
            </h1>
            <p className="mt-2 max-w-xl text-base text-slate-600">
              Pick a report below or upload a new PDF or photo for a calm, plain-English walkthrough.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
              type="button"
              disabled={uploading || analyzingDocId !== null}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden />
              {uploading ? "Uploading..." : "Upload report"}
            </button>
          </div>
        </div>

        {errorMsg ? (
          <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            {errorMsg}
          </div>
        ) : null}

        {/* Search (only shown when user has multiple reports) */}
        {labReports.length > 2 ? (
          <div className="mt-6">
            <label className="relative block max-w-sm">
              <span className="sr-only">Search reports</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                placeholder="Find a report..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
          </div>
        ) : null}

        {/* Empty State vs Spacious Card Grid */}
        {labReports.length === 0 ? (
          <div
            className="mt-8 cursor-pointer rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center transition hover:border-claro-blue hover:bg-blue-50/30"
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
              <Sparkles className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-xl font-semibold text-claro-ink">Upload your first lab report</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
              Drop a PDF or photo right here. We&apos;ll highlight what looks great, flag anything out of range, and write questions for your doctor.
            </p>
            <span className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white">
              <Upload className="h-4 w-4" aria-hidden />
              Choose PDF or photo
            </span>
          </div>
        ) : (
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredReports.map((doc) => {
              const analysis = latestAnalysisByDoc.get(doc.id);
              const isDone = analysis?.status === "completed";
              const isFailed = analysis?.status === "failed";
              const normalCount = isDone ? analysis.biomarkers.filter((m) => m.status === "normal").length : 0;
              const offCount = isDone ? analysis.biomarkers.length - normalCount : 0;

              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openReport(doc.id)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold",
                          isDone && analysis.health_status === "critical"
                            ? "bg-red-50 text-red-700"
                            : isDone && analysis.health_status === "needs_attention"
                              ? "bg-amber-50 text-amber-800"
                              : isDone
                                ? "bg-emerald-50 text-emerald-700"
                                : isFailed
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {isDone ? friendlyHealthLabel(analysis.health_status) : isFailed ? "Needs retry" : "Ready to analyze"}
                      </span>

                      {isDone ? (
                        <MiniScoreRing score={analysis.health_score} status={analysis.health_status} />
                      ) : (
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-claro-blue">
                          <FileText className="h-5 w-5" aria-hidden />
                        </span>
                      )}
                    </div>

                    <h2 className="mt-4 line-clamp-2 text-base font-semibold leading-snug text-claro-ink group-hover:text-claro-blue">
                      {doc.title}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {doc.source_date ? formatLocalDate(doc.source_date) : formatLocalDate(doc.created_at)}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                    <span className="text-slate-600">
                      {isDone
                        ? `${normalCount} normal · ${offCount} to watch`
                        : isFailed
                          ? "Tap to retry"
                          : "Tap to get summary"}
                    </span>
                    <span className="font-semibold text-claro-blue">
                      {isDone ? "Open →" : "Analyze →"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <p className="mt-8 text-center text-xs text-slate-500">
          MedClaro provides educational explanations only and does not diagnose or replace your doctor.
        </p>
      </div>
    );
  }

  // ---------- VIEW B: SPACIOUS FOCUSED READING VIEW ----------
  const isAnalyzingThis = analyzingDocId === activeDoc.id;
  const isCompleted = selected?.status === "completed";
  const overallSummary = isCompleted
    ? selected.analysis_payload?.overall_summary ||
      `${statusCounts.normal} of ${statusCounts.all} test results look normal.${
        statusCounts.abnormal ? ` ${statusCounts.abnormal} are outside the typical range and worth asking your doctor about.` : ""
      }`
    : "";
  const priorityActions = isCompleted
    ? selected.analysis_payload?.priority_actions?.length
      ? selected.analysis_payload.priority_actions
      : selected.doctor_prompts.slice(0, 3)
    : [];
  const listenText = isCompleted
    ? `${selected.document_title}. Wellness score ${selected.health_score} out of 100. ${overallSummary} ${
        priorityActions.length ? `Next steps: ${priorityActions.join(". ")}` : ""
      }`
    : "";

  const headline = isCompleted
    ? selected.health_status === "critical"
      ? "A few results need prompt attention"
      : selected.health_status === "needs_attention"
        ? "Mostly steady, with a few values to watch"
        : "Your results look reassuring overall"
    : activeDoc.title;

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:py-8 print:max-w-none print:p-0">
      {hiddenFileInput}

      {/* Calm Navigation & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-slate-600 transition hover:bg-white hover:text-claro-ink"
          type="button"
          onClick={() => {
            setActiveDocId(null);
            setMoreMenuOpen(false);
            setErrorMsg("");
            setSuccessMsg("");
          }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          All reports
        </button>

        <div className="flex items-center gap-2">
          {isCompleted ? <ReadAloudButton text={listenText} label="Listen" /> : null}
          <button
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            type="button"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden />
            Original PDF
          </button>
          {isCompleted ? (
            <button
              className="hidden min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 sm:inline-flex"
              type="button"
              onClick={() => window.print()}
            >
              <Printer className="h-3.5 w-3.5" aria-hidden />
              Print
            </button>
          ) : null}

          <div className="relative">
            <button
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50"
              type="button"
              aria-label="More options"
              onClick={() => setMoreMenuOpen((v) => !v)}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </button>
            {moreMenuOpen ? (
              <div className="absolute right-0 top-11 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  type="button"
                  disabled={analyzingDocId !== null}
                  onClick={() => runAnalysis(activeDoc.id)}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  Re-analyze report
                </button>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 sm:hidden"
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    window.print();
                  }}
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden />
                  Print summary
                </button>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden />
                  Upload another
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {errorMsg ? (
        <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {errorMsg}
        </div>
      ) : null}
      {successMsg ? (
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
          {successMsg}
        </div>
      ) : null}

      {/* Analyzing State */}
      {isAnalyzingThis ? (
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="mb-5 text-2xl font-semibold text-claro-ink">{activeDoc.title}</h1>
          <AnalysisProgressCard steps={REPORT_PROGRESS_STEPS} title="Reading your lab report..." />
        </div>
      ) : !selected ? (
        /* Unanalyzed Ready Card */
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
            <BrainCircuit className="h-7 w-7" aria-hidden />
          </span>
          <h1 className="mt-4 text-2xl font-semibold text-claro-ink">{activeDoc.title}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            This report is ready in your vault. Click below to extract every test result and get a simple explanation.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-claro-blue px-6 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
              type="button"
              disabled={analyzingDocId !== null}
              onClick={() => runAnalysis(activeDoc.id)}
            >
              <Sparkles className="h-4 w-4" aria-hidden />
              Explain this report
            </button>
            <button
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => setPreviewOpen(true)}
            >
              <Eye className="h-4 w-4" aria-hidden />
              Preview PDF
            </button>
          </div>
        </div>
      ) : selected.status === "failed" ? (
        /* Failed State */
        <div className="mt-6 rounded-3xl border border-rose-200 bg-white p-8 shadow-sm">
          <div className="flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-rose-50 text-claro-critical">
              <ShieldAlert className="h-6 w-6" aria-hidden />
            </span>
            <div>
              <h1 className="text-xl font-semibold text-claro-ink">We couldn&apos;t read this report</h1>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">
                {selected.failure_reason || "Something went wrong while analyzing this file."}
              </p>
              <button
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white"
                type="button"
                disabled={analyzingDocId !== null}
                onClick={() => runAnalysis(activeDoc.id)}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                Try again
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Completed Calm Reading View */
        <div className="mt-5 space-y-6">
          {/* Pinned Critical Strip */}
          {statusCounts.critical > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-900">
              <span className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-claro-critical" aria-hidden />
                {statusCounts.critical} critical result{statusCounts.critical === 1 ? "" : "s"} — please review promptly with your doctor.
              </span>
              <button
                className="font-semibold underline"
                type="button"
                onClick={() => {
                  setMarkerFilter("critical");
                  setActiveTab("results");
                }}
              >
                See now
              </button>
            </div>
          ) : null}

          {/* Warm Hero Summary Card */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-slate-500">
                    {selected.document_title}
                    {selected.completed_at ? ` · ${formatLocalDate(selected.completed_at)}` : ""}
                  </p>
                  <select
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold outline-none transition print:hidden",
                      selected.effective_status === "superseded" || selected.effective_status === "archived"
                        ? "border-slate-300 bg-slate-100 text-slate-600"
                        : selected.effective_status === "recheck_due"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : selected.effective_status === "historical"
                            ? "border-slate-200 bg-slate-100 text-slate-600"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    )}
                    value={selected.user_lifecycle?.status ?? "current"}
                    disabled={updatingLifecycle}
                    aria-label="Report lifecycle status"
                    onChange={(e) => updateReportLifecycle(selected.id, e.target.value)}
                  >
                    <option value="current">
                      {selected.system_freshness === "recheck_due"
                        ? "Recheck due (90d+)"
                        : selected.system_freshness === "historical"
                          ? "Historical (>6m)"
                          : "Current report"}
                    </option>
                    <option value="superseded">Replaced by newer</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-claro-ink sm:text-3xl">
                  {headline}
                </h1>
                <p className="mt-3 text-base leading-7 text-slate-600">{overallSummary}</p>
              </div>
              <LargeScoreRing score={selected.health_score} status={selected.health_status} />
            </div>

            {/* Clean Count Strip */}
            <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-5 print:hidden">
              <QuickStatChip
                label="Normal"
                count={statusCounts.normal}
                tone="green"
                onClick={() => {
                  setMarkerFilter("normal");
                  setActiveTab("results");
                }}
              />
              {statusCounts.high > 0 ? (
                <QuickStatChip
                  label="High"
                  count={statusCounts.high}
                  tone="red"
                  onClick={() => {
                    setMarkerFilter("high");
                    setActiveTab("results");
                  }}
                />
              ) : null}
              {statusCounts.low > 0 ? (
                <QuickStatChip
                  label="Low"
                  count={statusCounts.low}
                  tone="amber"
                  onClick={() => {
                    setMarkerFilter("low");
                    setActiveTab("results");
                  }}
                />
              ) : null}
              {statusCounts.critical > 0 ? (
                <QuickStatChip
                  label="Critical"
                  count={statusCounts.critical}
                  tone="critical"
                  onClick={() => {
                    setMarkerFilter("critical");
                    setActiveTab("results");
                  }}
                />
              ) : null}
              <QuickStatChip
                label="See all results"
                count={statusCounts.all}
                tone="slate"
                onClick={() => {
                  setMarkerFilter("all");
                  setActiveTab("results");
                }}
              />
            </div>
          </section>

          {/* Airy Underline Tabs */}
          <nav className="flex gap-6 overflow-x-auto border-b border-slate-200 px-1 print:hidden" aria-label="Report sections">
            {(
              [
                { key: "overview", label: "Overview" },
                { key: "results", label: `Test Results (${statusCounts.all})` },
                { key: "habits", label: "Food & Habits" },
                { key: "questions", label: "Doctor Questions" }
              ] as Array<{ key: ResultTab; label: string }>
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

          {/* Tab: Overview */}
          <div className={cn("space-y-5", activeTab !== "overview" && "hidden print:block")}>
            {priorityActions.length > 0 ? (
              <section className="rounded-2xl bg-blue-50/70 p-6">
                <h2 className="text-base font-semibold text-claro-ink">What to do next</h2>
                <ol className="mt-3 space-y-2.5 text-sm leading-6 text-slate-700">
                  {priorityActions.map((step, idx) => (
                    <li className="flex gap-3" key={idx}>
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-claro-blue shadow-sm">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-claro-amber" aria-hidden />
                <h2 className="text-base font-semibold text-claro-ink">Key takeaways</h2>
              </div>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
                {selected.key_findings.map((finding, idx) => (
                  <li key={idx}>{finding}</li>
                ))}
              </ul>
            </section>
          </div>

          {/* Tab: Test Results (inline range bars right on every row!) */}
          <div className={cn("space-y-4", activeTab !== "results" && "hidden print:block")}>
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between print:hidden">
              <div className="flex flex-wrap gap-1.5">
                {EXPLANATION_LEVELS.map((lvl) => (
                  <button
                    key={lvl.value}
                    type="button"
                    title={lvl.hint}
                    onClick={() => setExplanationLevel(lvl.value)}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      explanationLevel === lvl.value
                        ? "bg-claro-ink text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    )}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <label className="relative block flex-1 sm:w-48">
                  <span className="sr-only">Search tests</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs outline-none focus:border-claro-blue focus:bg-white"
                    placeholder="Search test..."
                    value={markerQuery}
                    onChange={(e) => setMarkerQuery(e.target.value)}
                  />
                </label>
                <select
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-claro-blue"
                  value={markerFilter}
                  onChange={(e) => setMarkerFilter(e.target.value)}
                  aria-label="Filter test results"
                >
                  <option value="all">All</option>
                  <option value="abnormal">To watch</option>
                  <option value="high">High</option>
                  <option value="low">Low</option>
                  <option value="critical">Critical</option>
                  <option value="normal">Normal</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
              {filteredMarkers.length === 0 ? (
                <div className="p-8">
                  <EmptyState title="No matching results" message="Try clearing your search or switching back to All." />
                </div>
              ) : (
                filteredMarkers.map((marker) => {
                  const isOpen = expandedMarker === marker.id;
                  const isOff = marker.status !== "normal" && marker.status !== "unknown";
                  return (
                    <div key={marker.id}>
                      <button
                        className={cn(
                          "w-full p-5 text-left transition hover:bg-slate-50/80",
                          isOff && "bg-rose-50/20"
                        )}
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedMarker(isOpen ? null : marker.id)}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-semibold text-claro-ink">{marker.name}</span>
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                                  marker.status === "normal"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : marker.status === "critical"
                                      ? "bg-red-100 text-red-800"
                                      : marker.status === "low"
                                        ? "bg-amber-50 text-amber-800"
                                        : "bg-rose-50 text-rose-700"
                                )}
                              >
                                {marker.status}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Normal range: {marker.normal_range || "not listed"}
                            </p>
                          </div>

                          <div className="flex items-center gap-3">
                            <span className={cn("text-lg font-semibold", isOff ? "text-claro-rose" : "text-claro-ink")}>
                              {marker.value}{" "}
                              <span className="text-xs font-normal text-slate-500">{marker.unit}</span>
                            </span>
                            <ChevronDown
                              className={cn("h-4 w-4 text-slate-400 transition", isOpen && "rotate-180")}
                              aria-hidden
                            />
                          </div>
                        </div>

                        {/* Inline visual range bar — readable without even expanding! */}
                        <InlineRangeBar valueStr={marker.value} rangeStr={marker.normal_range} status={marker.status} />
                      </button>

                      {isOpen ? (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 text-sm">
                          <p className="leading-6 text-slate-800">
                            {marker.explanations[explanationLevel] ?? marker.explanations.simple ?? marker.summary}
                          </p>
                          {marker.recommendations.length ? (
                            <ul className="mt-3 list-disc space-y-1 pl-5 text-slate-600">
                              {marker.recommendations.map((rec, idx) => (
                                <li key={idx}>{rec}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Tab: Food & Habits */}
          <div className={cn("grid gap-5 md:grid-cols-2", activeTab !== "habits" && "hidden print:grid")}>
            <CalmCard
              title="Food ideas"
              icon={<Utensils className="h-4 w-4 text-claro-mint" aria-hidden />}
              items={selected.food_guidance}
            />
            <CalmCard
              title="Daily habits"
              icon={<HeartPulse className="h-4 w-4 text-claro-blue" aria-hidden />}
              items={selected.lifestyle_guidance}
            />
          </div>

          {/* Tab: Doctor Questions */}
          <div className={cn("space-y-4", activeTab !== "questions" && "hidden print:block")}>
            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Stethoscope className="h-5 w-5 text-claro-blue" aria-hidden />
                  <h2 className="text-base font-semibold text-claro-ink">Questions to ask your doctor</h2>
                </div>
                <CopyQuestionsButton
                  questions={selected.doctor_prompts}
                  heading={`Questions for my doctor (${selected.document_title}):`}
                />
              </div>
              <ol className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
                {selected.doctor_prompts.map((q, idx) => (
                  <li className="flex gap-3 rounded-xl bg-slate-50 p-3.5" key={idx}>
                    <span className="font-semibold text-claro-blue">{idx + 1}.</span>
                    <span>{q}</span>
                  </li>
                ))}
              </ol>
            </section>

            <p className="px-2 text-xs leading-5 text-slate-500">{selected.disclaimer}</p>
          </div>
        </div>
      )}

      <DocumentPreviewDrawer
        open={previewOpen}
        documentId={activeDoc.id}
        title={activeDoc.title}
        filename={activeDoc.original_filename ?? selected?.source_document_reference}
        contentType={activeDoc.content_type}
        token={token}
        onClose={() => setPreviewOpen(false)}
      />
    </div>
  );
}

function friendlyHealthLabel(status: string) {
  if (status === "critical") return "Needs prompt care";
  if (status === "needs_attention") return "A few to watch";
  return "Looking good";
}

function MiniScoreRing({ score, status }: { score: number; status: string }) {
  const c = 2 * Math.PI * 16;
  const clamped = Math.max(0, Math.min(score, 100));
  const color = status === "critical" || clamped < 50 ? "#e11d48" : status === "needs_attention" || clamped < 80 ? "#d97706" : "#059669";
  return (
    <div className="relative grid h-11 w-11 shrink-0 place-items-center">
      <svg className="absolute inset-0 h-11 w-11 -rotate-90" viewBox="0 0 40 40">
        <circle cx="20" cy="20" fill="none" r="16" stroke="#e2e8f0" strokeWidth="4" />
        <circle
          cx="20"
          cy="20"
          fill="none"
          r="16"
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
          strokeLinecap="round"
          strokeWidth="4"
        />
      </svg>
      <span className="text-xs font-bold text-claro-ink">{score}</span>
    </div>
  );
}

function LargeScoreRing({ score, status }: { score: number; status: string }) {
  const c = 2 * Math.PI * 36;
  const clamped = Math.max(0, Math.min(score, 100));
  const color = status === "critical" || clamped < 50 ? "#e11d48" : status === "needs_attention" || clamped < 80 ? "#d97706" : "#059669";
  return (
    <div className="flex shrink-0 flex-col items-center">
      <div className="relative grid h-24 w-24 place-items-center" role="img" aria-label={`Score ${score} out of 100`}>
        <svg className="absolute inset-0 h-24 w-24 -rotate-90" viewBox="0 0 88 88">
          <circle cx="44" cy="44" fill="none" r="36" stroke="#edf2f7" strokeWidth="8" />
          <circle
            cx="44"
            cy="44"
            fill="none"
            r="36"
            stroke={color}
            strokeDasharray={c}
            strokeDashoffset={c - (clamped / 100) * c}
            strokeLinecap="round"
            strokeWidth="8"
          />
        </svg>
        <span className="text-2xl font-semibold text-claro-ink">{score}</span>
      </div>
      <span className="mt-1 text-xs text-slate-500">Wellness score</span>
    </div>
  );
}

function QuickStatChip({
  label,
  count,
  tone,
  onClick
}: {
  label: string;
  count: number;
  tone: "green" | "amber" | "red" | "critical" | "slate";
  onClick: () => void;
}) {
  const styles = {
    green: "bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
    amber: "bg-amber-50 text-amber-800 hover:bg-amber-100",
    red: "bg-rose-50 text-rose-800 hover:bg-rose-100",
    critical: "bg-red-100 text-red-900 hover:bg-red-200",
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

function InlineRangeBar({ valueStr, rangeStr, status }: { valueStr: string; rangeStr: string; status: string }) {
  const parsed = parseNumericRange(valueStr, rangeStr);
  if (!parsed) return null;
  const dot =
    status === "normal"
      ? "bg-emerald-500"
      : status === "critical"
        ? "bg-red-700"
        : status === "low"
          ? "bg-amber-500"
          : "bg-rose-500";
  return (
    <div className="mt-3 flex items-center gap-3">
      <div className="relative h-1.5 flex-1 rounded-full bg-slate-200">
        <div
          className="absolute inset-y-0 rounded-full bg-emerald-200"
          style={{ left: `${parsed.normalStartPct}%`, width: `${parsed.normalWidthPct}%` }}
        />
        <span
          className={cn("absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow", dot)}
          style={{ left: `${parsed.percent}%` }}
        />
      </div>
    </div>
  );
}

function CalmCard({ title, icon, items }: { title: string; icon: React.ReactNode; items: string[] }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-base font-semibold text-claro-ink">{title}</h2>
      </div>
      {items.length ? (
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">No items listed.</p>
      )}
    </section>
  );
}

function parseNumericRange(valueStr: string, rangeStr: string) {
  const valMatch = String(valueStr).replaceAll(",", "").match(/-?\d+(\.\d+)?/);
  if (!valMatch || !rangeStr) return null;
  const val = Number(valMatch[0]);
  const clean = String(rangeStr).replaceAll(",", "").trim();

  const band = clean.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (band) {
    const low = Number(band[1]);
    const high = Number(band[2]);
    if (high <= low) return null;
    const span = high - low;
    const min = low - span * 0.4;
    const max = high + span * 0.4;
    const toPct = (n: number) => Math.max(3, Math.min(97, ((n - min) / (max - min)) * 100));
    return {
      percent: toPct(val),
      normalStartPct: toPct(low),
      normalWidthPct: Math.max(10, toPct(high) - toPct(low))
    };
  }

  const upper = clean.match(/^<=?\s*(-?\d+(?:\.\d+)?)/);
  if (upper) {
    const high = Number(upper[1]);
    if (high <= 0) return null;
    const max = high * 1.8;
    const toPct = (n: number) => Math.max(3, Math.min(97, (n / max) * 100));
    return { percent: toPct(val), normalStartPct: 0, normalWidthPct: toPct(high) };
  }

  const lower = clean.match(/^>=?\s*(-?\d+(?:\.\d+)?)/);
  if (lower) {
    const low = Number(lower[1]);
    if (low <= 0) return null;
    const max = low * 2.2;
    const toPct = (n: number) => Math.max(3, Math.min(97, (n / max) * 100));
    return { percent: toPct(val), normalStartPct: toPct(low), normalWidthPct: 100 - toPct(low) };
  }

  return null;
}
