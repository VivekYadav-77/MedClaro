"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Car,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  Moon,
  MoreHorizontal,
  Pill,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Sun,
  Sunrise,
  Sunset,
  Upload,
  Utensils,
  Wine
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

type MedicationWarning = {
  id: number;
  medication: number | null;
  medication_name: string | null;
  warning_type: string;
  severity: string;
  title: string;
  message: string;
  action_prompt: string;
};

type MedicationSchedule = {
  id: number;
  dosage: string;
  frequency: string;
  timing: string[];
  start_date: string | null;
  end_date: string | null;
  reminder_status: string;
  notification_plan: {
    duration?: string;
    food_relation?: string;
    food_relation_label?: string;
    missed_dose_note?: string;
  };
  instructions: string;
};

type Medication = {
  id: number;
  brand_name: string;
  active_ingredient: string;
  strength: string;
  route: string;
  purpose: string;
  usage_guidance: string;
  side_effects: string[];
  food_warnings: string[];
  alcohol_warning: string;
  driving_warning: string;
  pregnancy_breastfeeding_note: string;
  user_status?: string;
  user_reason?: string;
  schedules: MedicationSchedule[];
  warnings: MedicationWarning[];
};

type DailyScheduleSlot = {
  medication_id: number;
  brand_name: string;
  strength: string;
  dosage: string;
  food_relation_label: string;
  duration: string;
};

type PrescriptionAnalysisPayload = {
  allergy_check_summary?: string;
  allergy_match_count?: number;
  doctor_questions?: string[];
  daily_schedule?: Record<string, DailyScheduleSlot[]>;
};

type PrescriptionAnalysis = {
  id: number;
  document: number;
  document_title: string;
  status: string;
  prescribed_by: string;
  prescription_date: string | null;
  expiry_date: string | null;
  is_expired: boolean;
  user_lifecycle?: { status: string; reason?: string; updated_at?: string } | null;
  effective_status?: string;
  mismatch_flags?: string[];
  summary: string;
  warnings: string[];
  safety_review_required: boolean;
  safety_review_notes: string[];
  model_name: string;
  prompt_version: string;
  source_document_reference: string;
  analysis_payload?: PrescriptionAnalysisPayload;
  failure_reason: string;
  medications: Medication[];
  medication_warnings: MedicationWarning[];
};

type ResultTab = "summary" | "schedule" | "medicines" | "questions";

const RX_PROGRESS_STEPS = [
  "Reading doctor details, date, and medicines",
  "Building your daily schedule & safety checks",
  "Checking against your saved allergies"
];

const SCHEDULE_SLOTS = [
  { key: "morning", label: "Morning", icon: Sunrise, tone: "text-amber-600 bg-amber-50 border-amber-200/70" },
  { key: "afternoon", label: "Afternoon", icon: Sun, tone: "text-orange-600 bg-orange-50 border-orange-200/70" },
  { key: "evening", label: "Evening", icon: Sunset, tone: "text-indigo-600 bg-indigo-50 border-indigo-200/70" },
  { key: "night", label: "Night", icon: Moon, tone: "text-blue-700 bg-blue-50 border-blue-200/70" },
  { key: "as_needed", label: "As Needed", icon: Clock, tone: "text-slate-600 bg-slate-50 border-slate-200/80" }
] as const;

export default function PrescriptionsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<UploadedVaultDoc[]>([]);
  const [analyses, setAnalyses] = useState<PrescriptionAnalysis[]>([]);
  const [allMedications, setAllMedications] = useState<Medication[]>([]);
  // null = Library View ("All Prescriptions"), number = Focused Reading View
  const [activeDocId, setActiveDocId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>("summary");
  const [searchQuery, setSearchQuery] = useState("");
  const [medicineScope, setMedicineScope] = useStoredState("medclaro:rx_scope", "selected");
  const [highlightedMedId, setHighlightedMedId] = useState<number | null>(null);
  const [analyzingDocId, setAnalyzingDocId] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDraggingPage, setIsDraggingPage] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [updatingLifecycle, setUpdatingLifecycle] = useState(false);
  const [updatingMedId, setUpdatingMedId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(true);

  const prescriptionDocs = useMemo(
    () => documents.filter((d) => d.document_type === "prescription"),
    [documents]
  );

  const latestAnalysisByDoc = useMemo(() => {
    const map = new Map<number, PrescriptionAnalysis>();
    for (const analysis of analyses) {
      const existing = map.get(analysis.document);
      if (!existing || (existing.status !== "completed" && analysis.status === "completed")) {
        map.set(analysis.document, analysis);
      }
    }
    return map;
  }, [analyses]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return prescriptionDocs;
    return prescriptionDocs.filter((doc) => {
      const a = latestAnalysisByDoc.get(doc.id);
      return [doc.title, doc.original_filename ?? "", a?.prescribed_by ?? "", doc.source_date ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [prescriptionDocs, latestAnalysisByDoc, searchQuery]);

  const activeDoc = useMemo(
    () => (activeDocId !== null ? prescriptionDocs.find((d) => d.id === activeDocId) ?? null : null),
    [prescriptionDocs, activeDocId]
  );

  const selected = useMemo(
    () => (activeDocId !== null ? latestAnalysisByDoc.get(activeDocId) ?? null : null),
    [activeDocId, latestAnalysisByDoc]
  );

  const displayedMedications = useMemo(() => {
    if (medicineScope === "selected" && selected?.status === "completed") {
      return selected.medications;
    }
    return allMedications;
  }, [allMedications, medicineScope, selected]);

  const prominentWarnings = useMemo(() => {
    if (!selected || selected.status !== "completed") return [];
    return selected.medication_warnings
      .filter((w) => severityRank(w.severity) >= 3)
      .sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  }, [selected]);

  const urgentWarning = prominentWarnings.find((w) => severityRank(w.severity) >= 4) ?? null;

  const dailySchedule = useMemo(() => {
    const raw = selected?.analysis_payload?.daily_schedule;
    if (raw && Object.values(raw).some((items) => items.length > 0)) {
      return raw;
    }
    const grouped: Record<string, DailyScheduleSlot[]> = {
      morning: [],
      afternoon: [],
      evening: [],
      night: [],
      as_needed: []
    };
    for (const med of selected?.status === "completed" ? selected.medications : []) {
      const schedule = med.schedules[0];
      const slots = schedule?.timing?.length ? schedule.timing : ["morning"];
      for (const slot of slots) {
        const key = slot in grouped ? slot : "as_needed";
        grouped[key].push({
          medication_id: med.id,
          brand_name: med.brand_name,
          strength: med.strength,
          dosage: schedule?.dosage || "As directed",
          food_relation_label: schedule?.notification_plan?.food_relation_label || "Any time",
          duration: schedule?.notification_plan?.duration || ""
        });
      }
    }
    return grouped;
  }, [selected]);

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
      const [docs, list, meds] = await Promise.all([
        documentsApi.list<UploadedVaultDoc[]>(token),
        apiGet<PrescriptionAnalysis[]>("/prescriptions/analyses/", token),
        apiGet<Medication[]>("/prescriptions/medications/", token)
      ]);
      setDocuments(docs);
      setAnalyses(list);
      setAllMedications(meds);

      const queryDoc =
        typeof window === "undefined"
          ? ""
          : new URLSearchParams(window.location.search).get("document") ?? "";
      if (queryDoc && docs.some((d) => d.id === Number(queryDoc) && d.document_type === "prescription")) {
        setActiveDocId(Number(queryDoc));
      }
    } catch {
      setErrorMsg("Could not load your prescriptions. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }

  function openPrescription(docId: number) {
    setActiveDocId(docId);
    setActiveTab("summary");
    setMoreMenuOpen(false);
    setErrorMsg("");
    setSuccessMsg("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleFileUpload(file: File | undefined | null) {
    if (!file || uploading || analyzingDocId !== null) return;
    const cleanTitle = file.name.replace(/\.[^/.]+$/, "").replaceAll("_", " ").replaceAll("-", " ").trim();
    const form = new FormData();
    form.append("title", cleanTitle || file.name);
    form.append("document_type", "prescription");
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
      const analysis = await apiJson<PrescriptionAnalysis>("/prescriptions/analyses/", {
        method: "POST",
        token,
        body: { document_id: targetDocId }
      });
      const freshMeds = await apiGet<Medication[]>("/prescriptions/medications/", token);
      setAnalyses((curr) => [analysis, ...curr.filter((a) => a.id !== analysis.id)]);
      setAllMedications(freshMeds);
      setMedicineScope("selected");
      setActiveTab("summary");
      setSuccessMsg("Prescription ready! Review your schedule and allergy check below.");
    } catch (error) {
      const detail =
        error instanceof ApiError &&
        error.details &&
        typeof error.details === "object" &&
        "detail" in error.details &&
        typeof (error.details as { detail?: unknown }).detail === "string"
          ? (error.details as { detail: string }).detail
          : null;
      setErrorMsg(detail || "We could not read this prescription. Try a clearer PDF or photo.");
    } finally {
      setAnalyzingDocId(null);
    }
  }

  async function updateRxLifecycle(analysisId: number, statusValue: string, reason = "") {
    setUpdatingLifecycle(true);
    setErrorMsg("");
    try {
      const updated = await apiJson<PrescriptionAnalysis>(`/prescriptions/analyses/${analysisId}/lifecycle/`, {
        method: "POST",
        token,
        body: { status: statusValue, reason }
      });
      const freshMeds = await apiGet<Medication[]>("/prescriptions/medications/", token);
      setAnalyses((curr) => curr.map((a) => (a.id === updated.id ? updated : a)));
      setAllMedications(freshMeds);
      setSuccessMsg(`Prescription status updated to ${statusValue.replaceAll("_", " ")}.`);
    } catch {
      setErrorMsg("Could not update prescription status. Please try again.");
    } finally {
      setUpdatingLifecycle(false);
    }
  }

  async function updateMedicationStatus(medId: number, statusValue: string, reason = "") {
    setUpdatingMedId(medId);
    setErrorMsg("");
    try {
      const updated = await apiJson<Medication>(`/prescriptions/medications/${medId}/status/`, {
        method: "POST",
        token,
        body: { status: statusValue, reason }
      });
      setAllMedications((curr) => curr.map((m) => (m.id === updated.id ? updated : m)));
      setAnalyses((curr) =>
        curr.map((rx) => ({
          ...rx,
          medications: rx.medications.map((m) => (m.id === updated.id ? updated : m))
        }))
      );
      setSuccessMsg(`Marked ${updated.brand_name} as ${statusValue}.`);
    } catch {
      setErrorMsg("Could not update medicine status. Please try again.");
    } finally {
      setUpdatingMedId(null);
    }
  }

  function jumpToMedication(medId: number | null) {
    if (!medId) return;
    setMedicineScope("selected");
    setActiveTab("medicines");
    setHighlightedMedId(medId);
    window.setTimeout(() => {
      document.getElementById(`med-card-${medId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    window.setTimeout(() => setHighlightedMedId(null), 2400);
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your prescriptions" />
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

  // ---------- VIEW A: CALM LIBRARY VIEW ("All Prescriptions") ----------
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
              <p className="mt-3 text-lg font-semibold text-claro-ink">Drop your prescription to analyze</p>
              <p className="mt-1 text-sm text-slate-500">PDF, image, or DOCX</p>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-claro-mint">Medicines &amp; Prescriptions</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
              Know what to take &amp; when
            </h1>
            <p className="mt-2 max-w-xl text-base text-slate-600">
              Select a prescription or upload a new one for a simple daily schedule and allergy check.
            </p>
          </div>
          <button
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
            type="button"
            disabled={uploading || analyzingDocId !== null}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" aria-hidden />
            {uploading ? "Uploading..." : "Upload prescription"}
          </button>
        </div>

        {errorMsg ? (
          <div className="mt-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
            {errorMsg}
          </div>
        ) : null}

        {prescriptionDocs.length > 2 ? (
          <div className="mt-6">
            <label className="relative block max-w-sm">
              <span className="sr-only">Search prescriptions</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                placeholder="Find by title or doctor..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
          </div>
        ) : null}

        {prescriptionDocs.length === 0 ? (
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
              <Pill className="h-7 w-7" aria-hidden />
            </span>
            <h2 className="mt-4 text-xl font-semibold text-claro-ink">Upload your first prescription</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
              Drop a PDF or photo right here. We&apos;ll organize your morning-to-night schedule and automatically flag allergy matches.
            </p>
            <span className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white">
              <Upload className="h-4 w-4" aria-hidden />
              Choose PDF or photo
            </span>
          </div>
        ) : (
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDocs.map((doc) => {
              const a = latestAnalysisByDoc.get(doc.id);
              const isDone = a?.status === "completed";
              const isFailed = a?.status === "failed";
              const hasUrgent = Boolean(a?.medication_warnings.some((w) => severityRank(w.severity) >= 4));

              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openPrescription(doc.id)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold",
                          hasUrgent
                            ? "bg-red-50 text-red-700"
                            : isDone && a.is_expired
                              ? "bg-amber-50 text-amber-800"
                              : isDone
                                ? "bg-emerald-50 text-emerald-700"
                                : isFailed
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {hasUrgent
                          ? "Safety alert"
                          : isDone && a.is_expired
                            ? "Older (>30 days)"
                            : isDone
                              ? "Active"
                              : isFailed
                                ? "Needs retry"
                                : "Ready to analyze"}
                      </span>

                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-claro-blue">
                        <Pill className="h-5 w-5" aria-hidden />
                      </span>
                    </div>

                    <h2 className="mt-4 line-clamp-2 text-base font-semibold leading-snug text-claro-ink group-hover:text-claro-blue">
                      {doc.title}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {isDone && a.prescribed_by ? `${a.prescribed_by} · ` : ""}
                      {isDone && a.prescription_date
                        ? formatLocalDate(a.prescription_date)
                        : doc.source_date
                          ? formatLocalDate(doc.source_date)
                          : formatLocalDate(doc.created_at)}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                    <span className="text-slate-600">
                      {isDone
                        ? `${a.medications.length} medicine${a.medications.length === 1 ? "" : "s"}`
                        : isFailed
                          ? "Tap to retry"
                          : "Tap to analyze"}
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
          Always confirm doses, allergies, and substitutions with your doctor or pharmacist.
        </p>
      </div>
    );
  }

  // ---------- VIEW B: SPACIOUS FOCUSED READING VIEW ----------
  const isAnalyzingThis = analyzingDocId === activeDoc.id;
  const isCompleted = selected?.status === "completed";
  const hasCriticalAlert = prominentWarnings.some((w) => severityRank(w.severity) >= 5);
  const doctorQuestions = isCompleted ? selected.analysis_payload?.doctor_questions ?? [] : [];
  const allergySummary = isCompleted ? selected.analysis_payload?.allergy_check_summary : "";
  const listenText = isCompleted
    ? `${selected.document_title}, prescribed by ${selected.prescribed_by || "your doctor"}. ${selected.summary}. ${
        allergySummary || ""
      } ${urgentWarning ? `Important alert: ${urgentWarning.title}. ${urgentWarning.message}` : ""}`
    : "";

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:py-8">
      {hiddenFileInput}

      {/* Calm Navigation & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
          All prescriptions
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
                  Re-analyze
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

      {isAnalyzingThis ? (
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="mb-5 text-2xl font-semibold text-claro-ink">{activeDoc.title}</h1>
          <AnalysisProgressCard steps={RX_PROGRESS_STEPS} title="Checking your medicines & allergies..." />
        </div>
      ) : !selected ? (
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
            <Pill className="h-7 w-7" aria-hidden />
          </span>
          <h1 className="mt-4 text-2xl font-semibold text-claro-ink">{activeDoc.title}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            Ready to extract your medicines, build a simple daily schedule, and check against your allergies.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-claro-blue px-6 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
              type="button"
              disabled={analyzingDocId !== null}
              onClick={() => runAnalysis(activeDoc.id)}
            >
              <Sparkles className="h-4 w-4" aria-hidden />
              Analyze this prescription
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
        <div className="mt-6 rounded-3xl border border-rose-200 bg-white p-8 shadow-sm">
          <div className="flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-rose-50 text-claro-critical">
              <ShieldAlert className="h-6 w-6" aria-hidden />
            </span>
            <div>
              <h1 className="text-xl font-semibold text-claro-ink">We couldn&apos;t read this prescription</h1>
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
        <div className="mt-5 space-y-6">
          {/* Pinned Allergy / Urgent Strip */}
          {urgentWarning ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-900">
              <span className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-claro-critical" aria-hidden />
                {urgentWarning.title}
              </span>
              {urgentWarning.medication ? (
                <button
                  className="font-semibold underline"
                  type="button"
                  onClick={() => jumpToMedication(urgentWarning.medication)}
                >
                  View {urgentWarning.medication_name || "medicine"}
                </button>
              ) : null}
            </div>
          ) : null}

          {/* Warm Hero Summary Card */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold",
                    selected.is_expired ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"
                  )}
                >
                  {selected.is_expired ? "Older than 30 days" : "Within 30 days"}
                </span>
                <span className="text-xs text-slate-500">
                  {selected.prescribed_by || "Doctor not listed"} · {formatLocalDate(selected.prescription_date)}
                </span>
              </div>

              <select
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 outline-none focus:border-claro-blue"
                value={selected.user_lifecycle?.status ?? (selected.is_expired ? "completed" : "active")}
                disabled={updatingLifecycle}
                aria-label="Prescription real-world status"
                onChange={(e) => updateRxLifecycle(selected.id, e.target.value)}
              >
                <option value="active">Taking now</option>
                <option value="ongoing_renewed">Ongoing (doctor renewed)</option>
                <option value="paused">Paused</option>
                <option value="completed">Finished course</option>
                <option value="stopped">Stopped by doctor</option>
              </select>
            </div>

            {selected.mismatch_flags?.includes("taking_expired_rx") ? (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
                Marked as currently taking, but dated over 30 days ago — confirm refill with your doctor.
              </div>
            ) : null}

            <h1 className="mt-2.5 text-2xl font-semibold tracking-tight text-claro-ink sm:text-3xl">
              {selected.document_title}
            </h1>
            <p className="mt-3 text-base leading-7 text-slate-600">{selected.summary}</p>

            {allergySummary ? (
              <div
                className={cn(
                  "mt-5 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold",
                  (selected.analysis_payload?.allergy_match_count ?? 0) > 0
                    ? "bg-red-100 text-red-900"
                    : "bg-emerald-50 text-emerald-800"
                )}
              >
                {(selected.analysis_payload?.allergy_match_count ?? 0) > 0 ? (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                )}
                <span>{allergySummary}</span>
              </div>
            ) : null}
          </section>

          {/* Airy Underline Tabs */}
          <nav className="flex gap-6 overflow-x-auto border-b border-slate-200 px-1" aria-label="Prescription sections">
            {(
              [
                { key: "summary", label: "Summary" },
                { key: "schedule", label: "Daily Schedule" },
                { key: "medicines", label: `Medicines (${selected.medications.length})` },
                { key: "questions", label: "Questions" }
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

          {/* Tab 1: Summary */}
          {activeTab === "summary" ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <MiniInfoTile label="Prescribed by" value={selected.prescribed_by || "Not listed"} />
                <MiniInfoTile label="Date" value={formatLocalDate(selected.prescription_date)} />
                <MiniInfoTile label="Review by" value={formatLocalDate(selected.expiry_date)} />
              </div>

              {prominentWarnings.length > 0 ? (
                <section
                  className={cn(
                    "rounded-2xl border p-6",
                    hasCriticalAlert ? "border-red-200 bg-red-50/70" : "border-amber-200 bg-amber-50/60"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <AlertTriangle className={cn("h-5 w-5", hasCriticalAlert ? "text-claro-critical" : "text-amber-700")} aria-hidden />
                    <h2 className="text-base font-semibold text-claro-ink">Things to check first</h2>
                  </div>
                  <div className="mt-4 space-y-3">
                    {prominentWarnings.map((warning) => (
                      <div className="rounded-xl bg-white p-4 shadow-sm" key={warning.id}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-claro-ink">{warning.title}</span>
                          {warning.medication ? (
                            <button
                              className="text-xs font-semibold text-claro-blue underline"
                              type="button"
                              onClick={() => jumpToMedication(warning.medication)}
                            >
                              View {warning.medication_name || "medicine"}
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-sm leading-6 text-slate-600">{warning.message}</p>
                        {warning.action_prompt ? (
                          <p className="mt-2 text-xs font-semibold text-claro-ink">{warning.action_prompt}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </section>
              ) : (
                <section className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 text-sm text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-claro-mint" aria-hidden />
                  <span>No urgent allergy, duplicate, or expiry alerts were found on this prescription.</span>
                </section>
              )}
            </div>
          ) : null}

          {/* Tab 2: Daily Schedule */}
          {activeTab === "schedule" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SCHEDULE_SLOTS.map(({ key, label, icon: SlotIcon, tone }) => {
                const items = dailySchedule[key] ?? [];
                return (
                  <section
                    key={key}
                    className={cn(
                      "rounded-2xl border p-5",
                      items.length ? tone : "border-slate-200/70 bg-white/70 text-slate-400"
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <SlotIcon className="h-4 w-4" aria-hidden />
                      <span>{label}</span>
                    </div>
                    {items.length ? (
                      <div className="mt-3 space-y-2.5">
                        {items.map((slot, idx) => (
                          <button
                            key={`${slot.medication_id}-${idx}`}
                            type="button"
                            onClick={() => jumpToMedication(slot.medication_id)}
                            className="block w-full rounded-xl bg-white p-3 text-left text-claro-ink shadow-sm transition hover:ring-2 hover:ring-blue-200"
                          >
                            <p className="font-semibold">{slot.brand_name}</p>
                            <p className="mt-0.5 text-xs text-slate-600">
                              {slot.dosage} · {slot.food_relation_label}
                            </p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs">No medicines scheduled</p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : null}

          {/* Tab 3: Medicines */}
          {activeTab === "medicines" ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  {medicineScope === "selected"
                    ? `${selected.medications.length} in this prescription`
                    : `${allMedications.length} across all saved prescriptions`}
                </p>
                <div className="inline-flex rounded-full bg-slate-100 p-1">
                  <button
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition",
                      medicineScope === "selected" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
                    )}
                    type="button"
                    onClick={() => setMedicineScope("selected")}
                  >
                    This Rx
                  </button>
                  <button
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold transition",
                      medicineScope === "all" ? "bg-white text-claro-ink shadow-sm" : "text-slate-600"
                    )}
                    type="button"
                    onClick={() => setMedicineScope("all")}
                  >
                    All ({allMedications.length})
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                {displayedMedications.map((med) => (
                  <CalmMedicineCard
                    key={med.id}
                    medication={med}
                    highlighted={highlightedMedId === med.id}
                    updating={updatingMedId === med.id}
                    onStatusChange={(nextStatus, reason) => updateMedicationStatus(med.id, nextStatus, reason)}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {/* Tab 4: Doctor / Pharmacist Questions */}
          {activeTab === "questions" ? (
            <div className="space-y-4">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Stethoscope className="h-5 w-5 text-claro-blue" aria-hidden />
                    <h2 className="text-base font-semibold text-claro-ink">Questions for your doctor or pharmacist</h2>
                  </div>
                  <CopyQuestionsButton
                    questions={doctorQuestions}
                    heading={`Questions about ${selected.document_title}:`}
                  />
                </div>
                {doctorQuestions.length ? (
                  <ol className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
                    {doctorQuestions.map((q, idx) => (
                      <li className="flex gap-3 rounded-xl bg-slate-50 p-3.5" key={idx}>
                        <span className="font-semibold text-claro-blue">{idx + 1}.</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">No specific questions generated.</p>
                )}
              </section>

              <p className="px-2 text-xs leading-5 text-slate-500">
                Always follow the instructions printed on your pharmacy label and ask a pharmacist before stopping or combining medicines.
              </p>
            </div>
          ) : null}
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

function MiniInfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-claro-ink">{value}</p>
    </div>
  );
}

function CalmMedicineCard({
  medication,
  highlighted,
  updating,
  onStatusChange
}: {
  medication: Medication;
  highlighted?: boolean;
  updating?: boolean;
  onStatusChange: (status: string, reason?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const schedule = medication.schedules[0];
  const foodLabel = schedule?.notification_plan?.food_relation_label;
  const duration = schedule?.notification_plan?.duration;
  const missedNote = schedule?.notification_plan?.missed_dose_note;
  const severeWarnings = medication.warnings.filter((w) => severityRank(w.severity) >= 4);
  const currentStatus = medication.user_status || schedule?.reminder_status || "active";

  return (
    <article
      id={`med-card-${medication.id}`}
      className={cn(
        "rounded-2xl border bg-white p-5 shadow-sm transition sm:p-6",
        highlighted
          ? "border-claro-blue ring-2 ring-blue-200"
          : severeWarnings.length
            ? "border-red-200"
            : "border-slate-200/80"
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-claro-ink">
            {medication.brand_name}{" "}
            {medication.strength ? <span className="text-base font-normal text-slate-500">{medication.strength}</span> : null}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Generic: {medication.active_ingredient}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-semibold outline-none transition",
              currentStatus === "completed" || currentStatus === "stopped"
                ? "border-slate-200 bg-slate-100 text-slate-600"
                : currentStatus === "paused"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
            )}
            value={currentStatus === "planned" ? "active" : currentStatus}
            disabled={updating}
            aria-label={`Status for ${medication.brand_name}`}
            onChange={(e) => onStatusChange(e.target.value, e.target.value === "stopped" ? "Stopped by user" : "")}
          >
            <option value="active">Taking</option>
            <option value="paused">Paused</option>
            <option value="completed">Finished</option>
            <option value="stopped">Stopped</option>
          </select>
          {foodLabel ? (
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-claro-blue">
              {foodLabel}
            </span>
          ) : null}
          {duration ? (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
              {duration}
            </span>
          ) : null}
        </div>
      </div>

      {severeWarnings.length ? (
        <div className="mt-4 space-y-2">
          {severeWarnings.map((w) => (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900" key={w.id}>
              <p className="font-semibold">{w.title}</p>
              <p className="mt-0.5 text-xs leading-5">{w.message}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-slate-500">What it&apos;s for</p>
          <p className="mt-1 leading-6 text-slate-800">{medication.purpose || "Not listed"}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">How to take</p>
          <p className="mt-1 leading-6 text-slate-800">
            {schedule ? `${schedule.dosage} · ${schedule.frequency}` : medication.usage_guidance || "Follow label"}
          </p>
        </div>
      </div>

      <button
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-claro-blue hover:underline"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronDown className={cn("h-4 w-4 transition", open && "rotate-180")} aria-hidden />
        {open ? "Hide safety details" : "Safety, side effects & missed dose"}
      </button>

      {open ? (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="flex items-center gap-1.5 font-semibold text-claro-ink">
                <Utensils className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Food notes
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                {medication.food_warnings.length ? medication.food_warnings.join(" • ") : "No special food restriction noted."}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="flex items-center gap-1.5 font-semibold text-claro-ink">
                <AlertTriangle className="h-3.5 w-3.5 text-claro-amber" aria-hidden /> Side effects
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                {medication.side_effects.length ? medication.side_effects.join(", ") : "None listed."}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 font-semibold text-claro-ink">
                <Wine className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Alcohol
              </p>
              <p className="mt-1 leading-5 text-slate-600">{medication.alcohol_warning || "Ask your pharmacist."}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 font-semibold text-claro-ink">
                <Car className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Driving
              </p>
              <p className="mt-1 leading-5 text-slate-600">{medication.driving_warning || "Avoid if dizzy."}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 font-semibold text-claro-ink">
                <Stethoscope className="h-3.5 w-3.5 text-claro-blue" aria-hidden /> Missed dose
              </p>
              <p className="mt-1 leading-5 text-slate-600">{missedNote || "Never double up doses."}</p>
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

function severityRank(severity: string) {
  return { critical: 5, high: 4, moderate: 3, low: 2, info: 1 }[severity] ?? 0;
}
