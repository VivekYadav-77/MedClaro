"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Copy, Loader2, Upload } from "lucide-react";
import { ApiError, documentsApi } from "@/lib/api";
import { cn } from "@/lib/ui";

export type UploadedVaultDoc = {
  id: number;
  title: string;
  document_type: string;
  status: string;
  source_date: string | null;
  created_at: string;
};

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
      className="rounded-md border border-blue-200 bg-blue-50 p-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 font-semibold text-claro-blue">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        <span>{title}</span>
      </div>
      <ol className="mt-3 space-y-2 text-sm">
        {steps.map((label, idx) => {
          const isDone = idx < stepIndex;
          const isCurrent = idx === stepIndex;
          return (
            <li
              className={cn(
                "flex items-center gap-2",
                isDone ? "text-claro-mint" : isCurrent ? "font-medium text-claro-ink" : "text-slate-500"
              )}
              key={label}
            >
              {isDone ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              ) : isCurrent ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-claro-blue" aria-hidden />
              ) : (
                <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300" aria-hidden />
              )}
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-slate-600">
        This usually takes 10–25 seconds depending on page count.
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
      className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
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

export function QuickVaultUploadButton({
  documentType,
  label,
  token,
  disabled,
  onUploaded,
  onError
}: {
  documentType: "lab_report" | "prescription";
  label: string;
  token: string | null;
  disabled?: boolean;
  onUploaded: (doc: UploadedVaultDoc) => void;
  onError: (message: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const cleanTitle = file.name.replace(/\.[^/.]+$/, "").replaceAll("_", " ").replaceAll("-", " ").trim();
    const form = new FormData();
    form.append("title", cleanTitle || file.name);
    form.append("document_type", documentType);
    form.append("file", file);

    setUploading(true);
    try {
      const uploaded = await documentsApi.upload<UploadedVaultDoc>(form, token);
      onUploaded(uploaded);
    } catch (error) {
      const detail =
        error instanceof ApiError && error.details && typeof error.details === "object"
          ? "Upload failed. Choose a valid PDF, image (PNG/JPG/WEBP), or DOCX under 20 MB."
          : "Could not upload file. Check your connection and try again.";
      onError(detail);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <button
        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-dashed border-claro-blue bg-blue-50/60 px-3 text-sm font-semibold text-claro-blue transition hover:bg-blue-50 disabled:opacity-60"
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
        {uploading ? "Uploading to vault..." : label}
      </button>
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
        onChange={handleFileChange}
      />
    </>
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
