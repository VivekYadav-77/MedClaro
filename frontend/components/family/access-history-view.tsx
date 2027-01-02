"use client";

import { Archive, ArrowLeft } from "lucide-react";
import { ConfirmDialog } from "@/components/design-system";
import { ToastNotice } from "@/components/toast-provider";
import { cn } from "@/lib/ui";

export type FamilyAuditCategory = "all" | "views" | "ai" | "permissions" | "invites";

export type FamilyAuditEvent = {
  id: number;
  action: string;
  summary: string;
  created_at: string;
};

function formatDateTime(iso?: string | null) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export function AccessHistoryView<
  TCircle extends { id: number; name: string },
  TRemoved extends { connection_key: string; other_name: string }
>({
  primaryCircle,
  auditEvents,
  auditCategory,
  removedList,
  archiveTarget,
  notice,
  onClearNotice,
  onBack,
  onCategoryChange,
  onRequestArchive,
  onCancelArchive,
  onConfirmArchive,
  onReinvite
}: {
  primaryCircle: TCircle | null;
  auditEvents: FamilyAuditEvent[];
  auditCategory: FamilyAuditCategory;
  removedList: TRemoved[];
  archiveTarget: TCircle | null;
  notice: string;
  onClearNotice: () => void;
  onBack: () => void;
  onCategoryChange: (cat: FamilyAuditCategory) => void;
  onRequestArchive: (circle: TCircle) => void;
  onCancelArchive: () => void;
  onConfirmArchive: () => Promise<void>;
  onReinvite: (item: TRemoved) => void;
}) {
  const filterItems: Array<{ key: FamilyAuditCategory; label: string }> = [
    { key: "all", label: "All" },
    { key: "views", label: "Views" },
    { key: "ai", label: "AI" },
    { key: "permissions", label: "Privacy" },
    { key: "invites", label: "Invites" }
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Family Care
        </button>
        {primaryCircle ? (
          <button
            type="button"
            onClick={() => onRequestArchive(primaryCircle)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
          >
            <Archive className="h-3.5 w-3.5" aria-hidden />
            Archive circle
          </button>
        ) : null}
      </div>

      <ToastNotice tone="success" message={notice} onDismiss={onClearNotice} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Access History</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Every time someone views your records, previews a document, asks AI, or changes access.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filterItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onCategoryChange(item.key)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition",
                  auditCategory === item.key
                    ? "bg-claro-blue text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 border-t border-slate-100 pt-4">
          {auditEvents.length ? (
            <ul className="divide-y divide-slate-100">
              {auditEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="flex flex-col gap-0.5 py-3 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="text-slate-800">{ev.summary || ev.action}</span>
                  <span className="text-xs text-slate-400">{formatDateTime(ev.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">
              No{" "}
              {auditCategory === "all"
                ? ""
                : `${filterItems.find((f) => f.key === auditCategory)?.label.toLowerCase()} `}
              activity recorded yet.
            </p>
          )}
        </div>
      </section>

      {removedList.length > 0 ? (
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">Removed members</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {removedList.map((c) => (
              <li key={c.connection_key} className="flex items-center justify-between py-2.5 text-sm">
                <span className="text-slate-700">{c.other_name}</span>
                <button
                  type="button"
                  onClick={() => onReinvite(c)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-claro-blue hover:bg-blue-50"
                >
                  Re-invite
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive circle?"
        message="This hides the circle while keeping your access history."
        confirmLabel="Archive"
        onCancel={onCancelArchive}
        onConfirm={() => void onConfirmArchive()}
      />
    </div>
  );
}
