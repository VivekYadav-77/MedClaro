"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Moon,
  Pill,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  Sun,
  Sunrise,
  Sunset,
  Utensils,
  Wine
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
  source?: string;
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

const RX_PROGRESS_STEPS = [
  "Reading doctor details, date, and medication list",
  "Checking doses, timing, interactions, and duplicates",
  "Cross-checking against your profile allergies"
];

const SCHEDULE_SLOTS = [
  { key: "morning", label: "Morning", icon: Sunrise },
  { key: "afternoon", label: "Afternoon", icon: Sun },
  { key: "evening", label: "Evening", icon: Sunset },
  { key: "night", label: "Night", icon: Moon },
  { key: "as_needed", label: "As Needed", icon: Clock }
] as const;

const inputClass =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none transition focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function PrescriptionsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [analyses, setAnalyses] = useState<PrescriptionAnalysis[]>([]);
  const [allMedications, setAllMedications] = useState<Medication[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [medicineScope, setMedicineScope] = useState<"selected" | "all">("selected");
  const [highlightedMedId, setHighlightedMedId] = useState<number | null>(null);
  const [highlightResult, setHighlightResult] = useState(false);
  const resultPaneRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "analyzing" | "loaded" | "error">("loading");
  const [message, setMessage] = useState("");

  const selected = useMemo(
    () => analyses.find((analysis) => analysis.id === selectedId) ?? analyses.find((a) => a.status === "completed") ?? analyses[0] ?? null,
    [analyses, selectedId]
  );

  const prescriptionDocuments = useMemo(
    () => documents.filter((document) => document.document_type === "prescription"),
    [documents]
  );

  const existingAnalysisForDoc = useMemo(() => {
    if (!documentId) return null;
    return analyses.find((a) => a.document === Number(documentId) && a.status === "completed") ?? null;
  }, [analyses, documentId]);

  const displayedMedications = useMemo(() => {
    if (medicineScope === "selected" && selected?.status === "completed") {
      return selected.medications;
    }
    return allMedications;
  }, [allMedications, medicineScope, selected]);

  // Prominent top alerts: critical, high, and moderate only (low/info stay calmly on medicine cards).
  const prominentWarnings = useMemo(() => {
    const warnings = selected?.medication_warnings ?? [];
    return warnings
      .filter((w) => severityRank(w.severity) >= 3)
      .sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  }, [selected]);

  const dailySchedule = useMemo(() => {
    const raw = selected?.analysis_payload?.daily_schedule;
    if (raw && Object.values(raw).some((items) => items.length > 0)) {
      return raw;
    }
    // Fallback grouping for older analyses created before v3
    const grouped: Record<string, DailyScheduleSlot[]> = {
      morning: [],
      afternoon: [],
      evening: [],
      night: [],
      as_needed: []
    };
    for (const med of selected?.medications ?? []) {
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
      setStatus("idle");
      return;
    }
    loadWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  async function loadWorkspace() {
    setStatus("loading");
    setMessage("");
    try {
      const [documentData, analysisData, medicationData] = await Promise.all([
        documentsApi.list<VaultDocument[]>(token),
        apiGet<PrescriptionAnalysis[]>("/prescriptions/analyses/", token),
        apiGet<Medication[]>("/prescriptions/medications/", token)
      ]);
      const queryDocumentId =
        typeof window === "undefined"
          ? ""
          : new URLSearchParams(window.location.search).get("document") ?? "";

      setDocuments(documentData);
      setAnalyses(analysisData);
      setAllMedications(medicationData);

      const matchingAnalysis = queryDocumentId
        ? analysisData.find((a) => a.document === Number(queryDocumentId) && a.status === "completed")
        : null;
      const initialSelected =
        matchingAnalysis ?? analysisData.find((a) => a.status === "completed") ?? analysisData[0] ?? null;

      setSelectedId(initialSelected?.id ?? null);
      setDocumentId(
        (current) =>
          queryDocumentId ||
          current ||
          documentData.find((item) => item.document_type === "prescription")?.id.toString() ||
          ""
      );
      setStatus("loaded");
    } catch {
      setStatus("error");
      setMessage("Could not load prescription workspace. Check your session and try again.");
    }
  }

  async function runAnalysis(event?: FormEvent<HTMLFormElement>, overrideDocId?: string) {
    event?.preventDefault();
    const targetDocId = overrideDocId ?? documentId;
    if (!targetDocId) {
      setStatus("error");
      setMessage("Choose or upload a prescription first.");
      return;
    }
    setStatus("analyzing");
    setMessage("");
    try {
      const analysis = await apiJson<PrescriptionAnalysis>("/prescriptions/analyses/", {
        method: "POST",
        token,
        body: { document_id: Number(targetDocId) }
      });
      const freshMedications = await apiGet<Medication[]>("/prescriptions/medications/", token);
      setSelectedId(analysis.id);
      setMedicineScope("selected");
      setAnalyses((current) => [analysis, ...current.filter((item) => item.id !== analysis.id)]);
      setAllMedications(freshMedications);
      setStatus("loaded");
      setMessage("Prescription analyzed successfully.");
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
      setMessage(detail || "Analysis failed. Confirm this is a readable prescription PDF or image and try again.");
    }
  }

  function openAnalysisResult(analysis: PrescriptionAnalysis) {
    setSelectedId(analysis.id);
    setMedicineScope("selected");
    setHighlightResult(true);
    window.setTimeout(() => {
      if (resultPaneRef.current) {
        resultPaneRef.current.scrollTo({ top: 0, behavior: "smooth" });
        resultPaneRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 30);
    window.setTimeout(() => setHighlightResult(false), 1400);
  }

  function jumpToMedication(medId: number | null) {
    if (!medId) return;
    setMedicineScope("selected");
    setHighlightedMedId(medId);
    window.setTimeout(() => {
      document.getElementById(`med-card-${medId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
    window.setTimeout(() => setHighlightedMedId(null), 2600);
  }

  if (!isReady || status === "loading") {
    return (
      <main className="min-h-screen bg-claro-background p-6">
        <LoadingState title="Loading prescription workspace" />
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

  const hasCriticalAlert = prominentWarnings.some((w) => severityRank(w.severity) >= 5);
  const doctorQuestions = selected?.analysis_payload?.doctor_questions ?? [];
  const allergySummary = selected?.analysis_payload?.allergy_check_summary;

  return (
    <main className="min-h-screen bg-claro-background">
      <PageHeader
        eyebrow="Prescription Intelligence"
        title="Clear Medicine Schedules & Safety Checks"
        description="Upload a prescription or pick one from your vault to see what each medicine does, when to take it, and whether anything clashes with your allergies."
        actions={
          <button className="inline-flex min-h-11 items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50" type="button" onClick={loadWorkspace}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            Refresh
          </button>
        }
        notice={
          <SafetyNotice
            title={hasCriticalAlert ? "Urgent allergy or safety check recommended" : "Pharmacist review encouraged"}
            tone={hasCriticalAlert ? "risk" : "info"}
          >
            Medication guidance is educational. Always confirm dosage, interactions, and stopping or switching medicines with your doctor or pharmacist.
          </SafetyNotice>
        }
      />

      <div className="mx-auto grid max-w-6xl gap-6 px-6 py-8 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:px-8">
        <aside className="space-y-5 lg:sticky lg:top-6">
          <form className="rounded-md border border-claro-border bg-white p-5 shadow-panel" onSubmit={runAnalysis}>
            <SectionHeader
              icon={FileText}
              title="Analyze a Prescription"
              description="Upload a new prescription directly or choose one from your vault."
            />
            <div className="mt-4 space-y-3">
              <QuickVaultUploadButton
                documentType="prescription"
                label="Upload new prescription (PDF / image)"
                token={token}
                disabled={status === "analyzing"}
                onUploaded={(uploaded) => {
                  setDocuments((current) => [uploaded, ...current.filter((item) => item.id !== uploaded.id)]);
                  setDocumentId(String(uploaded.id));
                  setStatus("loaded");
                  setMessage(`Uploaded "${uploaded.title}". Click Analyze prescription to extract medicines.`);
                }}
                onError={(err) => {
                  setStatus("error");
                  setMessage(err);
                }}
              />

              <div className="pt-1">
                <FormField label="Or choose from Medical Vault">
                  <select className={inputClass} value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
                    <option value="">Select prescription</option>
                    {prescriptionDocuments.map((document) => (
                      <option key={document.id} value={document.id}>
                        {document.title}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              {existingAnalysisForDoc ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-claro-mint" aria-hidden />
                    {selected?.id === existingAnalysisForDoc.id ? "Currently viewing" : "Already analyzed"}
                  </span>
                  <button
                    className="rounded px-2 py-1 font-semibold text-emerald-900 underline transition hover:bg-emerald-100"
                    type="button"
                    onClick={() => openAnalysisResult(existingAnalysisForDoc)}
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
                <Pill className="h-4 w-4" aria-hidden />
                {status === "analyzing"
                  ? "Analyzing..."
                  : existingAnalysisForDoc
                    ? "Re-analyze prescription"
                    : "Analyze prescription"}
              </button>

              {status === "analyzing" ? (
                <AnalysisProgressCard steps={RX_PROGRESS_STEPS} title="Checking your prescription..." />
              ) : null}
              {status === "error" ? <InlineValidation>{message}</InlineValidation> : null}
              {message && status === "loaded" ? <SuccessLine>{message}</SuccessLine> : null}
            </div>
          </form>

          <section className="rounded-md border border-claro-border bg-white p-5 shadow-panel">
            <SectionHeader icon={FileText} title="Prescription History" description={`${analyses.length} saved analyses`} />
            <div className="mt-4 max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
              {analyses.length ? (
                analyses.map((analysis) => {
                  const isFailed = analysis.status === "failed";
                  const urgentCount = analysis.medication_warnings.filter((w) => severityRank(w.severity) >= 4).length;
                  return (
                    <button
                      className={cn(
                        "w-full rounded-md border p-3 text-left transition",
                        selected?.id === analysis.id ? "border-claro-blue bg-blue-50" : "border-claro-border hover:bg-slate-50"
                      )}
                      key={analysis.id}
                      type="button"
                      onClick={() => {
                        setDocumentId(String(analysis.document));
                        openAnalysisResult(analysis);
                      }}
                    >
                      <span className="block truncate font-semibold text-claro-ink">{analysis.document_title}</span>
                      <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>
                          {isFailed
                            ? "Needs retry"
                            : `${analysis.medications.length} meds · ${analysis.prescription_date ? formatLocalDate(analysis.prescription_date) : "Date N/A"}`}
                        </span>
                        {isFailed ? (
                          <StatusBadge tone="critical">failed</StatusBadge>
                        ) : urgentCount > 0 ? (
                          <StatusBadge tone="critical">{urgentCount} urgent</StatusBadge>
                        ) : analysis.is_expired ? (
                          <StatusBadge tone="attention">expired</StatusBadge>
                        ) : (
                          <StatusBadge tone="success">active</StatusBadge>
                        )}
                      </span>
                    </button>
                  );
                })
              ) : (
                <EmptyState title="No analyses yet" message="Upload a prescription above to get started." />
              )}
            </div>
          </section>
        </aside>

        {!selected ? (
          <section className="rounded-md border border-claro-border bg-white p-8 shadow-panel">
            <EmptyState
              title="Ready to analyze your first prescription"
              message="Upload a PDF or photo of your prescription on the left to see a daily medicine schedule, allergy check, and doctor questions."
            />
          </section>
        ) : selected.status === "failed" ? (
          <section>
            <SafetyNotice title="This prescription could not be analyzed" tone="risk">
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
            className="space-y-6 lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto lg:pr-2"
          >
            {/* 1. Prescription Header Summary FIRST for clear context */}
            <section
              className={cn(
                "rounded-md border bg-white p-6 shadow-panel transition",
                highlightResult ? "border-claro-blue ring-2 ring-blue-200" : "border-claro-border"
              )}
            >
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={selected.is_expired ? "attention" : "success"}>
                      {selected.is_expired ? "Expired (>30 days)" : "Active"}
                    </StatusBadge>
                    {prominentWarnings.length > 0 ? (
                      <StatusBadge tone={hasCriticalAlert ? "critical" : "risk"}>
                        {prominentWarnings.length} important alert{prominentWarnings.length === 1 ? "" : "s"}
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="success">No urgent alerts</StatusBadge>
                    )}
                    <span className="text-xs font-medium text-slate-500">{selected.source_document_reference}</span>
                  </div>
                  <h2 className="mt-2 text-2xl font-semibold text-claro-ink">{selected.document_title}</h2>
                  <p className="mt-3 text-base leading-7 text-slate-700">{selected.summary}</p>
                </div>

                <dl className="shrink-0 space-y-2 rounded-md border border-claro-border bg-claro-muted p-4 text-sm md:w-64">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Doctor</dt>
                    <dd className="text-right font-semibold text-claro-ink">{selected.prescribed_by || "Not listed"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Prescribed</dt>
                    <dd className="font-medium text-slate-800">{formatLocalDate(selected.prescription_date)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Review by</dt>
                    <dd className="font-medium text-slate-800">{formatLocalDate(selected.expiry_date)}</dd>
                  </div>
                </dl>
              </div>

              {allergySummary ? (
                <div
                  className={cn(
                    "mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm",
                    (selected.analysis_payload?.allergy_match_count ?? 0) > 0
                      ? "border-red-200 bg-red-50 font-medium text-red-900"
                      : "border-emerald-200 bg-emerald-50 text-emerald-900"
                  )}
                >
                  {(selected.analysis_payload?.allergy_match_count ?? 0) > 0 ? (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-claro-critical" aria-hidden />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                  )}
                  <span>{allergySummary}</span>
                </div>
              ) : null}
            </section>

            {/* 2. Prominent Critical / High / Moderate Safety Alerts ONLY */}
            {prominentWarnings.length > 0 ? (
              <section
                className={cn(
                  "rounded-md border p-5 shadow-panel",
                  hasCriticalAlert ? "border-red-300 bg-red-50" : "border-amber-200 bg-amber-50/70"
                )}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className={cn("h-5 w-5", hasCriticalAlert ? "text-claro-critical" : "text-amber-700")} aria-hidden />
                  <h3 className="text-lg font-semibold text-claro-ink">Important Safety Alerts</h3>
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  Review these before starting or refilling this prescription. Minor cautions are listed inside each medicine card below.
                </p>
                <div className="mt-4 max-h-[300px] space-y-3 overflow-y-auto pr-1">
                  {prominentWarnings.map((warning) => (
                    <article className="rounded-md border border-white/80 bg-white p-4 shadow-sm" key={warning.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge tone={severityTone(warning.severity)}>{warning.severity}</StatusBadge>
                          <h4 className="font-semibold text-claro-ink">{warning.title}</h4>
                        </div>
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
                      <p className="mt-2 text-sm leading-6 text-slate-700">{warning.message}</p>
                      {warning.action_prompt ? (
                        <p className="mt-2 text-sm font-semibold text-claro-ink">{warning.action_prompt}</p>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 3. Daily Schedule View */}
            {Object.values(dailySchedule).some((items) => items.length > 0) ? (
              <section className="rounded-md border border-claro-border bg-white p-5 shadow-panel">
                <SectionHeader
                  icon={Clock}
                  title="Daily Schedule at a Glance"
                  description="Simple time-of-day guide built from this prescription. Always follow your doctor's exact label if anything differs."
                />
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  {SCHEDULE_SLOTS.map(({ key, label, icon: SlotIcon }) => {
                    const items = dailySchedule[key] ?? [];
                    return (
                      <div
                        className={cn(
                          "rounded-md border p-3",
                          items.length ? "border-blue-200 bg-blue-50/40" : "border-slate-200 bg-slate-50/50"
                        )}
                        key={key}
                      >
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-claro-ink">
                          <SlotIcon className={cn("h-4 w-4", items.length ? "text-claro-blue" : "text-slate-400")} aria-hidden />
                          <span>{label}</span>
                        </div>
                        {items.length ? (
                          <ul className="mt-2.5 space-y-2 text-xs">
                            {items.map((slot, idx) => (
                              <li key={`${slot.medication_id}-${idx}`}>
                                <button
                                  className="block w-full rounded bg-white p-2 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-claro-blue"
                                  type="button"
                                  onClick={() => jumpToMedication(slot.medication_id)}
                                >
                                  <span className="block font-semibold text-claro-ink">{slot.brand_name}</span>
                                  <span className="mt-0.5 block text-slate-600">{slot.dosage}</span>
                                  <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                                    {slot.food_relation_label}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-slate-400">None</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* 4. Scoped Medicine Cards */}
            <section className="rounded-md border border-claro-border bg-white p-5 shadow-panel">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <SectionHeader
                  icon={Pill}
                  title={medicineScope === "selected" ? "Medicines in This Prescription" : "All Saved Medicines"}
                  description={
                    medicineScope === "selected"
                      ? `${selected.medications.length} medicine(s) extracted from this prescription.`
                      : `${allMedications.length} medicine(s) across all analyzed prescriptions.`
                  }
                />
                <SegmentedControl
                  label="Medicine scope"
                  value={medicineScope}
                  onChange={(value) => setMedicineScope(value as "selected" | "all")}
                  options={[
                    { value: "selected", label: `This Rx (${selected.medications.length})` },
                    { value: "all", label: `All (${allMedications.length})` }
                  ]}
                />
              </div>
              <div className="mt-5 max-h-[600px] space-y-4 overflow-y-auto pr-1">
                {displayedMedications.length ? (
                  displayedMedications.map((medication) => (
                    <MedicationCard
                      key={medication.id}
                      medication={medication}
                      highlighted={highlightedMedId === medication.id}
                    />
                  ))
                ) : (
                  <EmptyState title="No medicines to display" message="Analyze a prescription to view medicine details." />
                )}
              </div>
            </section>

            {/* 5. Doctor / Pharmacist Questions */}
            {doctorQuestions.length > 0 ? (
              <section className="rounded-md border border-blue-200 bg-blue-50/70 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Stethoscope className="h-5 w-5 text-claro-blue" aria-hidden />
                    <h3 className="text-lg font-semibold text-claro-ink">Questions for Your Doctor or Pharmacist</h3>
                  </div>
                  <CopyQuestionsButton
                    questions={doctorQuestions}
                    heading={`Questions about ${selected.document_title}:`}
                  />
                </div>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-800">
                  {doctorQuestions.map((q, idx) => (
                    <li key={idx}>{q}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Calm footer metadata */}
            <div className="rounded-md bg-claro-muted p-4 text-xs text-slate-500">
              <details>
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

function MedicationCard({
  medication,
  highlighted
}: {
  medication: Medication;
  highlighted?: boolean;
}) {
  const [showMore, setShowMore] = useState(false);
  const schedule = medication.schedules[0];
  const foodLabel = schedule?.notification_plan?.food_relation_label;
  const duration = schedule?.notification_plan?.duration;
  const missedDoseNote = schedule?.notification_plan?.missed_dose_note;
  const severeMedWarnings = medication.warnings.filter((w) => severityRank(w.severity) >= 4);

  return (
    <article
      id={`med-card-${medication.id}`}
      className={cn(
        "rounded-md border p-4 transition",
        highlighted
          ? "border-claro-blue bg-blue-50/40 ring-2 ring-blue-200"
          : severeMedWarnings.length
            ? "border-red-200 bg-red-50/20"
            : "border-claro-border bg-white"
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-semibold text-claro-ink">
            {medication.brand_name}{" "}
            {medication.strength ? <span className="text-base font-medium text-slate-600">{medication.strength}</span> : null}
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            Generic: {medication.active_ingredient} · {medication.route || "oral"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {foodLabel ? <StatusBadge tone="info">{foodLabel}</StatusBadge> : null}
          {duration ? <StatusBadge tone="neutral">{duration}</StatusBadge> : null}
        </div>
      </div>

      {severeMedWarnings.length ? (
        <div className="mt-3 space-y-2">
          {severeMedWarnings.map((warning) => (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900" key={warning.id}>
              <StatusBadge tone={severityTone(warning.severity)}>{warning.severity}</StatusBadge>
              <span className="ml-2 font-semibold">{warning.title}</span>
              <p className="mt-1 text-xs leading-5">{warning.message}</p>
            </div>
          ))}
        </div>
      ) : null}

      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">What it&apos;s for</dt>
          <dd className="mt-1 leading-6 text-slate-800">{medication.purpose || "Not listed"}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">How to take</dt>
          <dd className="mt-1 leading-6 text-slate-800">
            {schedule ? `${schedule.dosage} · ${schedule.frequency}` : medication.usage_guidance || "Follow label"}
          </dd>
          {schedule?.instructions ? (
            <p className="mt-1 text-xs leading-5 text-slate-600">{schedule.instructions}</p>
          ) : null}
        </div>
      </dl>

      <button
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-claro-blue hover:underline"
        type="button"
        aria-expanded={showMore}
        onClick={() => setShowMore((open) => !open)}
      >
        <ChevronDown className={cn("h-4 w-4 transition", showMore && "rotate-180")} aria-hidden />
        {showMore
          ? "Hide safety & side-effect details"
          : "Side effects, alcohol, driving & missed-dose details"}
      </button>

      {showMore ? (
        <div className="mt-4 space-y-3 border-t border-claro-border pt-4">
          <div className="grid gap-3 md:grid-cols-2">
            <SafetyList icon={Utensils} title="Food notes" items={medication.food_warnings} />
            <SafetyList icon={AlertTriangle} title="Possible side effects" items={medication.side_effects} />
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Caution icon={Wine} label="Alcohol" text={medication.alcohol_warning} />
            <Caution icon={Car} label="Driving" text={medication.driving_warning} />
            <Caution icon={Stethoscope} label="Pregnancy" text={medication.pregnancy_breastfeeding_note} />
          </div>
          {missedDoseNote ? (
            <div className="rounded-md border border-slate-200 bg-claro-muted p-3 text-sm">
              <p className="font-semibold text-claro-ink">If you miss a dose</p>
              <p className="mt-1 leading-6 text-slate-700">{missedDoseNote}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function SafetyList({ icon: Icon, title, items }: { icon: typeof AlertTriangle; title: string; items: string[] }) {
  return (
    <section className="rounded-md bg-claro-muted p-3">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-claro-blue" aria-hidden />
        <h4 className="text-sm font-semibold text-claro-ink">{title}</h4>
      </div>
      {items.length ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-500">No notes extracted.</p>
      )}
    </section>
  );
}

function Caution({ icon: Icon, label, text }: { icon: typeof Wine; label: string; text: string }) {
  return (
    <div className="rounded-md border border-claro-border p-3 text-sm">
      <div className="flex items-center gap-2 font-semibold text-claro-ink">
        <Icon className="h-4 w-4 text-claro-blue" aria-hidden />
        {label}
      </div>
      <p className="mt-2 leading-6 text-slate-600">{text || "No specific note extracted."}</p>
    </div>
  );
}

function severityRank(severity: string) {
  return { critical: 5, high: 4, moderate: 3, low: 2, info: 1 }[severity] ?? 0;
}

function severityTone(severity: string): "neutral" | "info" | "success" | "attention" | "risk" | "critical" {
  if (severity === "critical") return "critical";
  if (severity === "high") return "risk";
  if (severity === "moderate") return "attention";
  if (severity === "low" || severity === "info") return "info";
  return "neutral";
}
