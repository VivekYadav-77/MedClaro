"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BrainCircuit,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  Minimize2,
  Pencil,
  Pill,
  Receipt,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X
} from "lucide-react";
import {
  DocumentPreviewDrawer,
  formatLocalDate
} from "@/components/analysis-helpers";
import { ConfirmDialog, Modal } from "@/components/design-system";
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import { ToastNotice } from "@/components/toast-provider";
import { API_URL, ApiError, apiJson, documentsApi } from "@/lib/api";
import {
  type CompressionMode,
  type CompressionResult,
  compressFileForUpload,
  formatFileSize
} from "@/lib/file-compression";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type DocumentRow = {
  id: number;
  title: string;
  document_type: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  status: string;
  description: string;
  source_date: string | null;
  analysis_handoff: {
    ready_for?: string;
    status?: string;
    notes?: string;
    compression?: {
      original_bytes?: number;
      stored_bytes?: number;
      saved_bytes?: number;
      saved_percent?: number;
      method?: string;
    };
  };
  failure_reason: string;
  preview_url: string | null;
  created_at: string;
  updated_at: string;
};

const DOCUMENT_TYPES = [
  { value: "lab_report", label: "Lab report", short: "Lab reports", icon: FileText, color: "bg-blue-50 text-claro-blue" },
  { value: "prescription", label: "Prescription", short: "Prescriptions", icon: Pill, color: "bg-teal-50 text-teal-700" },
  { value: "scan", label: "Scan / imaging", short: "Scans", icon: ScanLine, color: "bg-indigo-50 text-indigo-700" },
  { value: "mri", label: "MRI scan", short: "MRI", icon: ScanLine, color: "bg-indigo-50 text-indigo-700" },
  { value: "ct", label: "CT scan", short: "CT", icon: ScanLine, color: "bg-violet-50 text-violet-700" },
  { value: "vaccination_certificate", label: "Vaccination certificate", short: "Vaccines", icon: ShieldCheck, color: "bg-emerald-50 text-emerald-700" },
  { value: "insurance", label: "Insurance", short: "Insurance", icon: ShieldCheck, color: "bg-emerald-50 text-emerald-700" },
  { value: "insurance_document", label: "Insurance document", short: "Policy docs", icon: ShieldCheck, color: "bg-teal-50 text-teal-700" },
  { value: "invoice", label: "Invoice", short: "Invoices", icon: Receipt, color: "bg-amber-50 text-amber-700" },
  { value: "bill", label: "Medical bill", short: "Bills", icon: Receipt, color: "bg-orange-50 text-orange-700" },
  { value: "other", label: "Other", short: "Other", icon: FileCheck2, color: "bg-slate-100 text-slate-600" }
] as const;

function getTypeMeta(type: string) {
  return DOCUMENT_TYPES.find((item) => item.value === type) ?? DOCUMENT_TYPES[DOCUMENT_TYPES.length - 1];
}

export default function DocumentsPage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRow | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [isDraggingPage, setIsDraggingPage] = useState(false);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Upload modal form state
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [documentType, setDocumentType] = useState("lab_report");
  const [sourceDate, setSourceDate] = useState("");
  const [description, setDescription] = useState("");
  const [compressionMode, setCompressionMode] = useState<CompressionMode>("balanced");
  const [compressionPreview, setCompressionPreview] = useState<CompressionResult | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Edit modal form state
  const [editTarget, setEditTarget] = useState<DocumentRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editType, setEditType] = useState("lab_report");
  const [editSourceDate, setEditSourceDate] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const selectedDocument = useMemo(
    () => documents.find((doc) => doc.id === selectedDocId) ?? null,
    [documents, selectedDocId]
  );

  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: documents.length };
    for (const doc of documents) {
      counts[doc.document_type] = (counts[doc.document_type] ?? 0) + 1;
    }
    return counts;
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((doc) => {
      const matchesType = typeFilter === "all" || doc.document_type === typeFilter;
      const matchesQuery =
        !q ||
        [doc.title, doc.original_filename, doc.description]
          .join(" ")
          .toLowerCase()
          .includes(q);
      return matchesType && matchesQuery;
    });
  }, [documents, query, typeFilter]);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn]);

  useEffect(() => {
    if (!file) {
      setCompressionPreview(null);
      setCompressing(false);
      return;
    }
    let active = true;
    setCompressing(true);
    compressFileForUpload(file, compressionMode)
      .then((res) => {
        if (active) setCompressionPreview(res);
      })
      .finally(() => {
        if (active) setCompressing(false);
      });
    return () => {
      active = false;
    };
  }, [file, compressionMode]);

  async function loadDocuments() {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await documentsApi.list<DocumentRow[]>(token);
      setDocuments(data);
    } catch {
      setErrorMsg("Could not load your vault. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }

  function detectDocType(filename: string): string {
    const low = filename.toLowerCase();
    if (low.includes("vaccin") || low.includes("immuni") || low.includes("flu")) {
      return "vaccination_certificate";
    }
    if (low.includes("rx") || low.includes("prescription") || low.includes("med")) {
      return "prescription";
    }
    if (low.includes("mri")) return "mri";
    if (low.includes("ct_") || low.includes("ct-") || low.includes("ct ")) return "ct";
    if (low.includes("scan") || low.includes("xray")) return "scan";
    if (low.includes("insur") || low.includes("policy")) return "insurance";
    if (low.includes("bill")) return "bill";
    if (low.includes("invoice") || low.includes("receipt")) return "invoice";
    return "lab_report";
  }

  function openUploadModalWithFile(picked?: File | null) {
    if (picked) {
      setFile(picked);
      const cleanName = picked.name
        .replace(/\.[^/.]+$/, "")
        .replaceAll("_", " ")
        .replaceAll("-", " ")
        .trim();
      setTitle(cleanName);
      setDocumentType(detectDocType(picked.name));
      const dateMatch = picked.name.match(/(\d{4}-\d{2}-\d{2})/);
      setSourceDate(dateMatch ? dateMatch[1] : "");
    }
    setErrorMsg("");
    setUploadOpen(true);
  }

  function openEditModal(doc: DocumentRow) {
    setSelectedDocId(null);
    setEditTarget(doc);
    setEditTitle(doc.title);
    setEditType(doc.document_type);
    setEditSourceDate(doc.source_date ?? "");
    setEditDescription(doc.description ?? "");
    setEditError("");
    setErrorMsg("");
  }

  function extractDocApiError(err: unknown, fallback: string): string {
    if (err instanceof ApiError && err.details && typeof err.details === "object") {
      const details = err.details as Record<string, unknown>;
      if (typeof details.detail === "string" && details.detail.trim()) return details.detail;
      for (const value of Object.values(details)) {
        const first = Array.isArray(value) ? value[0] : value;
        if (typeof first === "string" && first.trim()) return first;
      }
    }
    return fallback;
  }

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editTarget) return;
    if (!editTitle.trim()) {
      setEditError("Document title cannot be empty.");
      return;
    }

    setSavingEdit(true);
    setEditError("");
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const updated = await apiJson<DocumentRow>(`/documents/${editTarget.id}/`, {
        method: "PATCH",
        token,
        body: {
          title: editTitle.trim(),
          document_type: editType,
          source_date: editSourceDate || null,
          description: editDescription.trim()
        }
      });
      setDocuments((curr) => curr.map((d) => (d.id === updated.id ? updated : d)));
      setEditTarget(null);
      setSuccessMsg(`Updated "${updated.title}".`);
    } catch (err) {
      const msg = extractDocApiError(err, "Could not save changes to this document. Please try again.");
      setEditError(msg);
      setErrorMsg(msg);
    } finally {
      setSavingEdit(false);
    }
  }

  function resetUploadModal() {
    setUploadOpen(false);
    setFile(null);
    setTitle("");
    setDescription("");
    setSourceDate("");
    setCompressionPreview(null);
    setCompressing(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setErrorMsg("Please choose a file before uploading.");
      return;
    }

    setUploading(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const result =
        compressionPreview && compressionPreview.originalBytes === file.size && !compressing
          ? compressionPreview
          : await compressFileForUpload(file, compressionMode);
      const uploadFile = result.file;

      const form = new FormData();
      form.append("title", title.trim() || file.name);
      form.append("document_type", documentType);
      form.append("description", description.trim());
      if (sourceDate) form.append("source_date", sourceDate);
      form.append("file", uploadFile);

      const uploaded = await documentsApi.upload<DocumentRow>(form, token);
      const normalized: DocumentRow = {
        ...uploaded,
        status: uploaded.status || "uploaded"
      };
      setDocuments((curr) => [normalized, ...curr.filter((d) => d.id !== normalized.id)]);
      resetUploadModal();

      const serverSaved = normalized.analysis_handoff?.compression?.saved_bytes ?? 0;
      const totalSaved = result.savedBytes + serverSaved;
      if (totalSaved > 0 && file.size > 0) {
        const totalPct = Math.round((totalSaved / file.size) * 100);
        setSuccessMsg(
          `Saved "${normalized.title}" (${formatFileSize(file.size)} → ${formatFileSize(normalized.size_bytes)}, ${totalPct}% smaller).`
        );
      } else {
        setSuccessMsg(`Saved "${normalized.title}" to your vault.`);
      }
    } catch {
      setErrorMsg("Upload failed. Use PDF, PNG, JPG, WEBP, DOC, or DOCX under 20 MB.");
    } finally {
      setUploading(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await apiJson<null>(`/documents/${target.id}/`, { method: "DELETE", token });
      setDocuments((curr) => curr.filter((d) => d.id !== target.id));
      if (selectedDocId === target.id) setSelectedDocId(null);
      setSuccessMsg(`Removed "${target.title}" from your vault.`);
    } catch {
      setErrorMsg("Could not delete this document. Please try again.");
    }
  }

  async function downloadDocument(doc: DocumentRow) {
    try {
      const response = await fetch(`${API_URL}/documents/${doc.id}/download/`, {
        headers: token ? { Authorization: `Token ${token}` } : undefined
      });
      if (!response.ok) throw new Error("download failed");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = doc.original_filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg("Download failed. Please refresh your session and try again.");
    }
  }

  function analyzeDocument(doc: DocumentRow) {
    if (doc.document_type === "lab_report") {
      router.push(`/reports?document=${doc.id}`);
    } else if (doc.document_type === "prescription") {
      router.push(`/prescriptions?document=${doc.id}`);
    }
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your Medical Vault" />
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
        openUploadModalWithFile(e.dataTransfer.files?.[0]);
      }}
    >
      {isDraggingPage ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-blue-950/30 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-claro-blue bg-white px-12 py-10 text-center shadow-2xl">
            <Upload className="mx-auto h-10 w-10 text-claro-blue" aria-hidden />
            <p className="mt-3 text-lg font-semibold text-claro-ink">Drop file to add to your vault</p>
            <p className="mt-1 text-sm text-slate-500">PDF, image, DOC, or DOCX</p>
          </div>
        </div>
      ) : null}

      {/* Warm Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Medical Vault</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            All your health records, safely in one place
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Store lab reports, prescriptions, scans, and bills privately — then preview or analyze any record in one click.
          </p>
        </div>

        <button
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          type="button"
          onClick={() => openUploadModalWithFile(null)}
        >
          <Upload className="h-4 w-4" aria-hidden />
          Upload document
        </button>
      </div>

      {/* Floating Feedback Notifications */}
      <ToastNotice tone="error" message={errorMsg} onDismiss={() => setErrorMsg("")} />
      <ToastNotice tone="success" message={successMsg} onDismiss={() => setSuccessMsg("")} />

      {/* Compact Search + Type Pills + View Toggle */}
      {documents.length > 0 ? (
        <div className="mt-7 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block flex-1 sm:max-w-sm">
              <span className="sr-only">Search documents</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                placeholder="Search by title, filename, or note..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>

            <div className="inline-flex self-start rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              <button
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  viewMode === "grid" ? "bg-slate-100 text-claro-ink" : "text-slate-500 hover:text-claro-ink"
                )}
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden />
                Cards
              </button>
              <button
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  viewMode === "list" ? "bg-slate-100 text-claro-ink" : "text-slate-500 hover:text-claro-ink"
                )}
                type="button"
                onClick={() => setViewMode("list")}
                aria-label="List view"
              >
                <List className="h-3.5 w-3.5" aria-hidden />
                List
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <FilterChip
              active={typeFilter === "all"}
              label="All"
              count={typeCounts.all ?? 0}
              onClick={() => setTypeFilter("all")}
            />
            {DOCUMENT_TYPES.filter((t) => (typeCounts[t.value] ?? 0) > 0).map((type) => (
              <FilterChip
                key={type.value}
                active={typeFilter === type.value}
                label={type.short}
                count={typeCounts[type.value] ?? 0}
                onClick={() => setTypeFilter(type.value)}
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Empty State / Card Grid / List */}
      {documents.length === 0 ? (
        <div
          className="mt-8 cursor-pointer rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center transition hover:border-claro-blue hover:bg-blue-50/30"
          role="button"
          tabIndex={0}
          onClick={() => openUploadModalWithFile(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openUploadModalWithFile(null);
            }
          }}
        >
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
            <Sparkles className="h-7 w-7" aria-hidden />
          </span>
          <h2 className="mt-4 text-xl font-semibold text-claro-ink">Your Medical Vault is empty</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            Drop any PDF or photo right here to keep your lab reports, prescriptions, and scans organized and private.
          </p>
          <span className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white">
            <Upload className="h-4 w-4" aria-hidden />
            Upload your first file
          </span>
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-10">
          <EmptyState title="No matching records" message="Try clearing your search or switching to All documents." />
        </div>
      ) : viewMode === "grid" ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDocuments.map((doc) => {
            const meta = getTypeMeta(doc.document_type);
            const Icon = meta.icon;
            const canAnalyze = doc.document_type === "lab_report" || doc.document_type === "prescription";
            const isAnalyzed = doc.status === "analyzed";

            return (
              <article
                key={doc.id}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md"
              >
                <button
                  className="w-full text-left"
                  type="button"
                  onClick={() => setSelectedDocId(doc.id)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={cn("grid h-10 w-10 place-items-center rounded-xl", meta.color)}>
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <StatusPill status={doc.status} />
                  </div>

                  <h2 className="mt-4 line-clamp-2 text-base font-semibold leading-snug text-claro-ink group-hover:text-claro-blue">
                    {doc.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {meta.label} · {doc.source_date ? formatLocalDate(doc.source_date) : formatLocalDate(doc.created_at)}
                  </p>
                </button>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200"
                      type="button"
                      onClick={() => setPreviewDoc(doc)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden />
                      View
                    </button>
                    <button
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-claro-ink"
                      type="button"
                      onClick={() => openEditModal(doc)}
                      aria-label={`Edit ${doc.title}`}
                      title="Edit details"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-claro-ink"
                      type="button"
                      onClick={() => downloadDocument(doc)}
                      aria-label={`Download ${doc.title}`}
                      title="Download"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>

                  {canAnalyze ? (
                    <button
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-claro-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
                      type="button"
                      onClick={() => analyzeDocument(doc)}
                    >
                      <BrainCircuit className="h-3.5 w-3.5" aria-hidden />
                      {isAnalyzed ? "Open insights" : "Analyze"}
                    </button>
                  ) : (
                    <button
                      className="text-xs font-semibold text-claro-blue hover:underline"
                      type="button"
                      onClick={() => setSelectedDocId(doc.id)}
                    >
                      Details →
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mt-6 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          {filteredDocuments.map((doc) => {
            const meta = getTypeMeta(doc.document_type);
            const Icon = meta.icon;
            const canAnalyze = doc.document_type === "lab_report" || doc.document_type === "prescription";
            const isAnalyzed = doc.status === "analyzed";

            return (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 transition hover:bg-slate-50/70"
              >
                <button
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  type="button"
                  onClick={() => setSelectedDocId(doc.id)}
                >
                  <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", meta.color)}>
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-claro-ink">{doc.title}</span>
                      <StatusPill status={doc.status} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {meta.label} · {doc.source_date ? formatLocalDate(doc.source_date) : formatLocalDate(doc.created_at)} · {formatBytes(doc.size_bytes)}
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    type="button"
                    onClick={() => setPreviewDoc(doc)}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden />
                    View
                  </button>
                  {canAnalyze ? (
                    <button
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-claro-blue px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
                      type="button"
                      onClick={() => analyzeDocument(doc)}
                    >
                      <BrainCircuit className="h-3.5 w-3.5" aria-hidden />
                      {isAnalyzed ? "Open insights" : "Analyze"}
                    </button>
                  ) : null}
                  <button
                    className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-claro-ink"
                    type="button"
                    onClick={() => openEditModal(doc)}
                    aria-label={`Edit ${doc.title}`}
                    title="Edit details"
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-claro-ink"
                    type="button"
                    onClick={() => downloadDocument(doc)}
                    aria-label={`Download ${doc.title}`}
                  >
                    <Download className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-8 text-center text-xs text-slate-500">
        All files are private to your account and protected by your signed-in session.
      </p>

      {/* Focused Upload Modal */}
      <Modal title="Add a health document" open={uploadOpen} onClose={resetUploadModal} size="lg">
        <form className="space-y-4" onSubmit={submitUpload}>
          <button
            className={cn(
              "flex min-h-28 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-5 text-center transition",
              file
                ? "border-emerald-300 bg-emerald-50/60"
                : "border-slate-300 bg-slate-50 hover:border-claro-blue hover:bg-blue-50/40"
            )}
            type="button"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className={cn("h-6 w-6", file ? "text-claro-mint" : "text-claro-blue")} aria-hidden />
            <span className="mt-2 text-sm font-semibold text-claro-ink">
              {file ? file.name : "Choose PDF, image, DOC, or DOCX"}
            </span>
            <span className="mt-0.5 text-xs text-slate-500">
              {file ? `${formatFileSize(file.size)} · Click to change file` : "Up to 20 MB · Auto-compressed for storage"}
            </span>
          </button>
          <input
            ref={fileInputRef}
            className="sr-only"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) {
                setFile(picked);
                setDocumentType(detectDocType(picked.name));
                if (!title) {
                  setTitle(picked.name.replace(/\.[^/.]+$/, "").replaceAll("_", " ").replaceAll("-", " ").trim());
                }
                const dateMatch = picked.name.match(/(\d{4}-\d{2}-\d{2})/);
                if (dateMatch && !sourceDate) setSourceDate(dateMatch[1]);
              }
            }}
          />

          {/* File Compression Controls */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Minimize2 className="h-3.5 w-3.5 text-claro-mint" aria-hidden />
                Storage compression
              </p>
              <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
                {(
                  [
                    { id: "balanced", label: "Balanced" },
                    { id: "compact", label: "Compact" },
                    { id: "original", label: "Original" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCompressionMode(opt.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                      compressionMode === opt.id
                        ? "bg-claro-ink text-white"
                        : "text-slate-600 hover:text-claro-ink"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-5 text-slate-600">
              {!file ? (
                "Images are converted to tiny WebP/JPEG right in your browser; PDF and DOCX files are losslessly optimized on the server."
              ) : compressing ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  Checking compression savings...
                </span>
              ) : compressionPreview?.wasCompressed ? (
                <span className="font-medium text-emerald-700">
                  {formatFileSize(compressionPreview.originalBytes)} → {formatFileSize(compressionPreview.compressedBytes)} ({compressionPreview.note})
                </span>
              ) : (
                compressionPreview?.note || "Ready to upload."
              )}
            </p>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Document type</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DOCUMENT_TYPES.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  onClick={() => setDocumentType(type.value)}
                  className={cn(
                    "min-h-10 rounded-xl border px-3 text-xs font-semibold transition",
                    documentType === type.value
                      ? "border-claro-blue bg-blue-50 text-claro-blue"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">
              Title
              <input
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                placeholder="e.g. Lipid Panel Dec 2026"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Report / Rx date (optional)
              <input
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                type="date"
                value={sourceDate}
                onChange={(e) => setSourceDate(e.target.value)}
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-slate-600">
            Notes (optional)
            <textarea
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
              rows={2}
              placeholder="Clinic name, doctor, or quick context..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={resetUploadModal}
            >
              Cancel
            </button>
            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              type="submit"
              disabled={uploading || compressing || !file}
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
              {uploading ? "Uploading..." : "Save to vault"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Document Modal */}
      <Modal
        title="Edit document details"
        open={Boolean(editTarget)}
        onClose={() => {
          setEditError("");
          setEditTarget(null);
        }}
        size="lg"
      >
        <form className="space-y-4" onSubmit={submitEdit}>
          {editError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {editError}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">
              Title
              <input
                required
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Document date (optional)
              <input
                className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
                type="date"
                value={editSourceDate}
                onChange={(e) => setEditSourceDate(e.target.value)}
              />
            </label>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Document type</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DOCUMENT_TYPES.map((type) => (
                <button
                  key={type.value}
                  type="button"
                  onClick={() => setEditType(type.value)}
                  className={cn(
                    "min-h-10 rounded-xl border px-3 text-xs font-semibold transition",
                    editType === type.value
                      ? "border-claro-blue bg-blue-50 text-claro-blue"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-xs font-semibold text-slate-600">
            Notes (optional)
            <textarea
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100"
              rows={3}
              placeholder="Clinic name, doctor, or quick context..."
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              onClick={() => setEditTarget(null)}
            >
              Cancel
            </button>
            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              type="submit"
              disabled={savingEdit}
            >
              {savingEdit ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
              {savingEdit ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Centered Document Details Modal */}
      <Modal
        title="Document Details"
        open={Boolean(selectedDocument)}
        onClose={() => setSelectedDocId(null)}
        size="lg"
      >
        {selectedDocument ? (
          <div className="space-y-5">
            <div className="flex items-start gap-3.5">
              {(() => {
                const meta = getTypeMeta(selectedDocument.document_type);
                const Icon = meta.icon;
                return (
                  <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", meta.color)}>
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                );
              })()}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold leading-snug text-claro-ink">
                    {selectedDocument.title}
                  </h2>
                  <StatusPill status={selectedDocument.status} />
                </div>
                <p className="mt-1 truncate text-xs text-slate-500">
                  {selectedDocument.original_filename}
                </p>
              </div>
            </div>

            {selectedDocument.description ? (
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">
                {selectedDocument.description}
              </p>
            ) : null}

            <dl className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-sm sm:grid-cols-2">
              <DetailRow label="Category" value={getTypeMeta(selectedDocument.document_type).label} />
              <DetailRow
                label="Document date"
                value={selectedDocument.source_date ? formatLocalDate(selectedDocument.source_date) : "Not added"}
              />
              <DetailRow label="Stored size" value={formatFileSize(selectedDocument.size_bytes)} />
              <DetailRow label="Uploaded" value={formatLocalDate(selectedDocument.created_at)} />
              {(selectedDocument.analysis_handoff?.compression?.saved_bytes ?? 0) > 0 ? (
                <div className="sm:col-span-2">
                  <DetailRow
                    label="Storage saved"
                    value={`${formatFileSize(selectedDocument.analysis_handoff.compression?.saved_bytes ?? 0)} (${selectedDocument.analysis_handoff.compression?.saved_percent ?? 0}% lossless)`}
                  />
                </div>
              ) : null}
            </dl>

            {selectedDocument.failure_reason ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-900">
                {selectedDocument.failure_reason}
              </div>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              {selectedDocument.document_type === "lab_report" ||
              selectedDocument.document_type === "prescription" ? (
                <button
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 sm:col-span-2"
                  type="button"
                  onClick={() => analyzeDocument(selectedDocument)}
                >
                  <BrainCircuit className="h-4 w-4" aria-hidden />
                  {selectedDocument.status === "analyzed" ? "Open AI insights" : "Analyze with AI"}
                </button>
              ) : null}
              <button
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                onClick={() => {
                  const doc = selectedDocument;
                  setSelectedDocId(null);
                  setPreviewDoc(doc);
                }}
              >
                <Eye className="h-4 w-4" aria-hidden />
                Preview original file
              </button>
              <button
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                onClick={() => openEditModal(selectedDocument)}
              >
                <Pencil className="h-4 w-4" aria-hidden />
                Edit details
              </button>
              <button
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                onClick={() => downloadDocument(selectedDocument)}
              >
                <Download className="h-4 w-4" aria-hidden />
                Download
              </button>
              <button
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-claro-rose hover:bg-rose-50"
                type="button"
                onClick={() => setDeleteTarget(selectedDocument)}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                Delete from vault
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Authenticated PDF / Image Preview Drawer */}
      <DocumentPreviewDrawer
        open={Boolean(previewDoc)}
        documentId={previewDoc?.id ?? null}
        title={previewDoc?.title ?? "Document"}
        filename={previewDoc?.original_filename}
        contentType={previewDoc?.content_type}
        token={token}
        onClose={() => setPreviewDoc(null)}
      />

      {/* Clean Delete Confirmation Modal */}
      <ConfirmDialog
        title="Delete document?"
        message={`"${deleteTarget?.title ?? ""}" will be removed from your Medical Vault.`}
        confirmLabel="Delete"
        open={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

function FilterChip({
  active,
  count,
  label,
  onClick
}: {
  active: boolean;
  count: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
        active
          ? "bg-claro-ink text-white shadow-sm"
          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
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

function StatusPill({ status }: { status?: string | null }) {
  const safeStatus = (status || "uploaded").trim() || "uploaded";
  const map: Record<string, { label: string; cls: string }> = {
    analyzed: { label: "Analyzed", cls: "bg-emerald-50 text-emerald-700" },
    failed: { label: "Needs retry", cls: "bg-rose-50 text-rose-700" },
    needs_review: { label: "Review", cls: "bg-amber-50 text-amber-800" },
    processing: { label: "Processing", cls: "bg-blue-50 text-claro-blue" },
    queued: { label: "Queued", cls: "bg-blue-50 text-claro-blue" },
    uploaded: { label: "Stored", cls: "bg-slate-100 text-slate-600" }
  };
  const info = map[safeStatus] ?? { label: safeStatus.replaceAll("_", " "), cls: "bg-slate-100 text-slate-600" };
  return <span className={cn("inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold", info.cls)}>{info.label}</span>;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-claro-ink">{value}</dd>
    </div>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
