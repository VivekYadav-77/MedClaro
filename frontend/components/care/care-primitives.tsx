"use client";

import { useEffect, type ReactNode } from "react";
import { useToast } from "@/components/toast-provider";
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
  const toast = useToast();

  useEffect(() => {
    if (!banner?.text) return;
    if (banner.tone === "error") {
      toast.error(banner.text);
    } else {
      toast.success(banner.text);
    }
    onDismiss();
  }, [banner, onDismiss, toast]);

  return null;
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
