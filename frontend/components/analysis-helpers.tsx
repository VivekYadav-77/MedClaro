"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Square,
  Upload,
  Volume2
} from "lucide-react";
import { DocumentViewer } from "@/components/document-viewer";
import { ApiError, documentsApi } from "@/lib/api";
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
  previewUrlOverride,
  onClose
}: {
  open: boolean;
  documentId: number | null;
  title: string;
  filename?: string;
  contentType?: string;
  token: string | null;
  previewUrlOverride?: string | null;
  onClose: () => void;
}) {
  return (
    <DocumentViewer
      open={open}
      documentId={documentId}
      title={title}
      filename={filename}
      contentType={contentType}
      token={token ?? ""}
      previewUrlOverride={previewUrlOverride}
      onClose={onClose}
    />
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
