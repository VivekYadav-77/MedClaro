"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Square,
  Upload,
  Volume2,
  X
} from "lucide-react";
import { API_URL, ApiError, documentsApi } from "@/lib/api";
import { cn } from "@/lib/ui";

export type UploadedVaultDoc = {
  id: number;
  title: string;
  document_type: string;
  status: string;
  source_date: string | null;
  created_at: string;
  original_filename?: string;
  content_type?: string;
};

export function useStoredState(key: string, fallback: string): [string, (value: string) => void] {
  const [state, setState] = useState<string>(fallback);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved) setState(saved);
    } catch {
      // Ignore storage access errors in restricted browsing modes.
    }
  }, [key]);

  function update(value: string) {
    setState(value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors.
    }
  }

  return [state, update];
}

export function AnalysisProgressCard({
  steps,
  title = "Analyzing your document..."
}: {
  steps: string[];
  title?: string;
}) {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const timers = steps.slice(1).map((_, idx) =>
      window.setTimeout(() => setStepIndex(idx + 1), (idx + 1) * 3500)
    );
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [steps]);

  return (
    <div
      className="rounded-md border border-blue-200 bg-blue-50 p-5"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 text-base font-semibold text-claro-blue">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
        <span>{title}</span>
      </div>
      <ol className="mt-4 space-y-2.5 text-sm">
        {steps.map((label, idx) => {
          const isDone = idx < stepIndex;
          const isCurrent = idx === stepIndex;
          return (
            <li
              className={cn(
                "flex items-center gap-2.5",
                isDone ? "text-claro-mint" : isCurrent ? "font-medium text-claro-ink" : "text-slate-500"
              )}
              key={label}
            >
              {isDone ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              ) : isCurrent ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-claro-blue" aria-hidden />
              ) : (
                <span className="inline-block h-4 w-4 shrink-0 rounded-full border border-slate-300" aria-hidden />
              )}
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs text-slate-600">
        This usually takes 10–25 seconds depending on document size.
      </p>
    </div>
  );
}

export function CopyQuestionsButton({
  questions,
  heading = "Questions for my doctor:",
  label = "Copy questions"
}: {
  questions: string[];
  heading?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!questions.length) return;
    const text = [heading, ...questions.map((q, idx) => `${idx + 1}. ${q}`)].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
      type="button"
      disabled={!questions.length}
      onClick={handleCopy}
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-claro-mint" aria-hidden />
          Copied!
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden />
          {label}
        </>
      )}
    </button>
  );
}

const SPEECH_LANG_MAP: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  bn: "bn-IN",
  ta: "ta-IN",
  te: "te-IN",
  mr: "mr-IN",
  gu: "gu-IN",
  kn: "kn-IN",
  ml: "ml-IN",
  pa: "pa-IN",
  ur: "ur-PK"
};

export function ReadAloudButton({
  text,
  label = "Listen",
  stopLabel = "Stop",
  language
}: {
  text: string;
  label?: string;
  stopLabel?: string;
  language?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }, [text]);

  if (!supported || !text.trim()) return null;

  function toggleSpeak() {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const activeLang = (language || document.documentElement.lang || "en").toLowerCase();
    utterance.lang = SPEECH_LANG_MAP[activeLang] || activeLang || "en-IN";
    const isSenior = document.documentElement.dataset.seniorMode === "true";
    utterance.rate = isSenior ? 0.84 : 0.96;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  }

  return (
    <button
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold shadow-sm transition",
        speaking
          ? "border-claro-blue bg-blue-50 text-claro-blue"
          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      )}
      type="button"
      onClick={toggleSpeak}
      aria-pressed={speaking}
    >
      {speaking ? (
        <>
          <Square className="h-3 w-3 fill-current" aria-hidden />
          {stopLabel}
        </>
      ) : (
        <>
          <Volume2 className="h-3.5 w-3.5" aria-hidden />
          {label}
        </>
      )}
    </button>
  );
}

export function SmartDropUploadZone({
  documentType,
  label,
  hint = "PDF, PNG, JPG, WEBP or DOCX · Auto-analyzes right away",
  token,
  disabled,
  compact = false,
  onUploadedAndAnalyze,
  onError
}: {
  documentType: "lab_report" | "prescription";
  label: string;
  hint?: string;
  token: string | null;
  disabled?: boolean;
  compact?: boolean;
  onUploadedAndAnalyze: (doc: UploadedVaultDoc) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  async function processFile(file: File | undefined | null) {
    if (!file || disabled || uploading) return;
    const cleanTitle = file.name
      .replace(/\.[^/.]+$/, "")
      .replaceAll("_", " ")
      .replaceAll("-", " ")
      .trim();
    const form = new FormData();
    form.append("title", cleanTitle || file.name);
    form.append("document_type", documentType);
    form.append("file", file);

    setUploading(true);
    try {
      const uploaded = await documentsApi.upload<UploadedVaultDoc>(form, token);
      onUploadedAndAnalyze(uploaded);
    } catch (error) {
      const detail =
        error instanceof ApiError && error.details && typeof error.details === "object"
          ? "Upload failed. Use a valid PDF, image (PNG/JPG/WEBP), or DOCX under 20 MB."
          : "Could not upload file. Check your connection and try again.";
      onError(detail);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      {compact ? (
        <button
          className="inline-flex min-h-10 items-center gap-2 rounded-md bg-claro-blue px-3.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
          <span>{uploading ? "Uploading..." : label}</span>
        </button>
      ) : (
        <div
          className={cn(
            "cursor-pointer rounded-md border border-dashed px-3 py-3 text-center transition",
            isDragging
              ? "border-claro-blue bg-blue-50 ring-2 ring-blue-200"
              : "border-slate-300 bg-slate-50/70 hover:border-claro-blue hover:bg-blue-50/40",
            (disabled || uploading) && "pointer-events-none opacity-60"
          )}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            processFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="flex items-center justify-center gap-2 text-sm font-semibold text-claro-blue">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
            <span>{uploading ? "Uploading & starting..." : isDragging ? "Drop to analyze" : label}</span>
          </div>
          <p className="mt-1 text-[11px] leading-4 text-slate-500">{hint}</p>
        </div>
      )}
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
        onChange={(event) => processFile(event.target.files?.[0])}
      />
    </>
  );
}

export function DocumentPreviewDrawer({
  open,
  documentId,
  title,
  filename,
  contentType,
  token,
  onClose
}: {
  open: boolean;
  documentId: number | null;
  title: string;
  filename?: string;
  contentType?: string;
  token: string | null;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mime, setMime] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !documentId) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, documentId, onClose]);

  useEffect(() => {
    if (!open || !documentId) return;

    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError("");
    setBlobUrl(null);

    fetch(`${API_URL}/documents/${documentId}/preview/`, {
      headers: token ? { Authorization: `Token ${token}` } : undefined
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load file preview.");
        const detectedType = response.headers.get("content-type") || contentType || "";
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setMime(detectedType.toLowerCase());
        setBlobUrl(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load the original file preview. You can still try downloading it.");
        setLoading(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, documentId, token, contentType]);

  if (!open || !documentId) return null;

  const isPdf = mime.includes("pdf") || (filename || "").toLowerCase().endsWith(".pdf");
  const isImage =
    mime.startsWith("image/") || /\.(png|jpg|jpeg|webp)$/i.test(filename || "");

  function handleDownload() {
    if (!blobUrl) return;
    const link = window.document.createElement("a");
    link.href = blobUrl;
    link.download = filename || `${title}.pdf`;
    link.click();
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-6 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${title}`}
      onClick={onClose}
    >
      <div
        className="flex h-[min(88vh,860px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-claro-ink">{title}</h2>
            {filename ? <p className="truncate text-xs text-slate-500">{filename}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {blobUrl ? (
              <>
                <a
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  href={blobUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Open in tab</span>
                </a>
                <button
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  type="button"
                  onClick={handleDownload}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Download</span>
                </button>
              </>
            ) : null}
            <button
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100 p-3 sm:p-5">
          {loading ? (
            <div className="grid h-full place-items-center text-sm text-slate-600">
              <div className="flex items-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-claro-blue" aria-hidden />
                <span>Loading original document...</span>
              </div>
            </div>
          ) : error ? (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-claro-rose">
              <p>{error}</p>
            </div>
          ) : blobUrl && isPdf ? (
            <iframe
              className="h-full w-full rounded-xl border border-slate-200 bg-white shadow-sm"
              src={`${blobUrl}#view=FitH`}
              title={`PDF preview of ${title}`}
            />
          ) : blobUrl && isImage ? (
            <div className="flex min-h-full items-center justify-center">
              <img
                className="max-h-full max-w-full rounded-xl border border-slate-200 bg-white object-contain shadow-sm"
                src={blobUrl}
                alt={title}
              />
            </div>
          ) : (
            <div className="grid h-full place-items-center p-6 text-center">
              <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <FileText className="mx-auto h-8 w-8 text-slate-400" aria-hidden />
                <p className="mt-3 text-sm font-semibold text-claro-ink">Inline preview unavailable</p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  This file format cannot be rendered directly inside the browser. Use Download above to inspect it.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Formats ISO dates (YYYY-MM-DD or full timestamps) safely without UTC off-by-one shifts.
 */
export function formatLocalDate(value: string | null | undefined): string {
  if (!value) return "Not listed";
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, year, month, day] = match;
    const localDate = new Date(Number(year), Number(month) - 1, Number(day));
    return localDate.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}
