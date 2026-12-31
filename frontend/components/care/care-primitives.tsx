"use client";

import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/ui";

export type VaultDocOption = {
  id: number;
  title: string;
  document_type: string;
  source_date: string | null;
};

export const careInputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export function extractCareError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.details && typeof err.details === "object") {
    const details = err.details as Record<string, unknown>;
    if (typeof details.detail === "string" && details.detail.trim()) return details.detail;
    for (const val of Object.values(details)) {
      const first = Array.isArray(val) ? val[0] : val;
      if (typeof first === "string" && first.trim()) return first;
    }
  }
  return fallback;
}

export function CareBanner({
  banner,
  onDismiss
}: {
  banner: { tone: "success" | "error"; text: string } | null;
  onDismiss: () => void;
}) {
  if (!banner) return null;
  return (
    <div
      role={banner.tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm",
        banner.tone === "error"
          ? "border-rose-200 bg-rose-50 text-rose-900"
          : "border-emerald-200 bg-emerald-50 text-emerald-900"
      )}
    >
      {banner.tone === "error" ? (
        <AlertCircle className="h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
      ) : (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
      )}
      <span className="flex-1">{banner.text}</span>
      <button type="button" onClick={onDismiss} className="text-xs font-semibold opacity-70 hover:opacity-100">
        Dismiss
      </button>
    </div>
  );
}

export function CareCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm", className)}>
      {children}
    </section>
  );
}

export function CareField({
  label,
  hint,
  children
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <div className="mt-1.5">{children}</div>
      {hint ? <p className="mt-1 text-[11px] font-normal text-slate-500">{hint}</p> : null}
    </label>
  );
}

export function CareEmpty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-5 py-8 text-center">
      <p className="text-sm text-slate-600">{text}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
