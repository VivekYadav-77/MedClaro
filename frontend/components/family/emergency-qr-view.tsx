"use client";

import Link from "next/link";
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Loader2,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck
} from "lucide-react";
import { ConfirmDialog } from "@/components/design-system";
import { EmergencyQrCode } from "@/components/emergency-qr";
import { ToastNotice } from "@/components/toast-provider";
import type { EmergencyProfile } from "@/components/shared-person-view";
import { cn } from "@/lib/ui";

export type FamilyEmergencyShare = {
  id: number;
  label: string;
  token: string;
  qr_payload: { public_path?: string };
  keep_synced?: boolean;
  access_count?: number;
  last_refreshed_at?: string | null;
  is_active: boolean;
  is_expired: boolean;
  expires_at: string;
  last_accessed_at: string | null;
};

const DURATION_OPTIONS = [
  { label: "24 hours", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "7 days", hours: 168 }
];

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

export function EmergencyQrView({
  origin,
  preview,
  shares,
  shareLabel,
  shareHours,
  keepSynced,
  creatingShare,
  refreshingToken,
  revokeTarget,
  notice,
  onClearNotice,
  onBack,
  onShareLabelChange,
  onShareHoursChange,
  onKeepSyncedChange,
  onCreateQr,
  onRefreshShare,
  onToggleSync,
  onCopyLink,
  onRequestRevoke,
  onCancelRevoke,
  onConfirmRevoke
}: {
  origin: string;
  preview: EmergencyProfile | null;
  shares: FamilyEmergencyShare[];
  shareLabel: string;
  shareHours: number;
  keepSynced: boolean;
  creatingShare: boolean;
  refreshingToken: string;
  revokeTarget: FamilyEmergencyShare | null;
  notice: string;
  onClearNotice: () => void;
  onBack: () => void;
  onShareLabelChange: (v: string) => void;
  onShareHoursChange: (h: number) => void;
  onKeepSyncedChange: (v: boolean) => void;
  onCreateQr: () => Promise<void>;
  onRefreshShare: (share: FamilyEmergencyShare) => Promise<void>;
  onToggleSync: (share: FamilyEmergencyShare) => Promise<void>;
  onCopyLink: (url: string, label: string) => Promise<void>;
  onRequestRevoke: (share: FamilyEmergencyShare) => void;
  onCancelRevoke: () => void;
  onConfirmRevoke: () => Promise<void>;
}) {
  const activeShares = shares.filter((s) => s.is_active && !s.is_expired);

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Family Care
        </button>
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
          <Link href="/care?tab=insurance" className="text-emerald-700 hover:underline">
            Insurance opt-ins
          </Link>
          <Link href="/care?tab=appointments" className="text-claro-blue hover:underline">
            Doctor opt-ins
          </Link>
          <Link href="/profile" className="text-slate-500 hover:text-claro-blue">
            Edit info in Profile →
          </Link>
        </div>
      </div>

      <ToastNotice tone="success" message={notice} onDismiss={onClearNotice} />

      <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm print:hidden">
        <h1 className="text-lg font-semibold text-slate-900">My Emergency QR Card</h1>
        <p className="mt-1 text-xs text-slate-500">
          Anyone scanning this sees only critical info (blood group, allergies, active medicines, contacts &amp; opted-in insurance/doctors) — no sign-in needed.
        </p>

        {preview ? (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-rose-50 px-3 py-1 font-semibold text-rose-800">
              Blood: {preview.blood_group || "Not set"}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              Allergies: {preview.allergies?.length ?? 0}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              Active meds: {preview.current_medicines?.length ?? 0}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              Contacts: {preview.emergency_contacts?.length ?? 0}
            </span>
            <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
              Insurance: {preview.insurance?.length ?? 0} opted in
            </span>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-claro-blue">
              Doctors: {preview.doctor_contacts?.length ?? 0} opted in
            </span>
          </div>
        ) : null}

        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              value={shareLabel}
              onChange={(e) => onShareLabelChange(e.target.value)}
              placeholder="Card name (e.g. Wallet Emergency Card)"
              className="min-h-10 flex-1 rounded-xl border border-slate-200 px-3 text-sm focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />
            <div className="flex gap-1.5">
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  onClick={() => onShareHoursChange(opt.hours)}
                  className={cn(
                    "min-h-10 rounded-xl border px-3 text-xs font-semibold",
                    shareHours === opt.hours
                      ? "border-rose-600 bg-rose-600 text-white"
                      : "border-slate-200 text-slate-700"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={creatingShare}
              onClick={() => void onCreateQr()}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700"
            >
              {creatingShare ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              Create QR
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={keepSynced}
              onChange={(e) => onKeepSyncedChange(e.target.checked)}
              className="h-4 w-4 rounded accent-emerald-600"
            />
            <span>
              <strong className="text-slate-900">Live-sync automatically</strong> — keep this QR updated if you change allergies, medicines, or emergency opt-ins
            </span>
          </label>
        </div>
      </section>

      {activeShares.map((s) => {
        const publicPath = s.qr_payload?.public_path || `/emergency/${s.token}`;
        const fullUrl = `${origin}${publicPath}`;
        const isLive = s.keep_synced !== false;
        const isRefreshing = refreshingToken === s.token;
        return (
          <article
            key={s.token}
            className="flex flex-col items-center gap-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:flex-row"
          >
            <EmergencyQrCode url={fullUrl} size={156} showDownload />
            <div className="flex-1 space-y-2.5 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <h2 className="text-lg font-semibold text-slate-900">{s.label}</h2>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    isLive
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-600 ring-1 ring-slate-200"
                  )}
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden />
                  {isLive ? "Live-synced" : "Static snapshot"}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Expires {formatDateTime(s.expires_at)}
                {typeof s.access_count === "number" ? ` · ${s.access_count} scan(s)` : ""}
                {s.last_accessed_at ? ` · Last scanned ${formatDateTime(s.last_accessed_at)}` : ""}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start print:hidden">
                <button
                  type="button"
                  onClick={() => void onCopyLink(fullUrl, "Emergency link")}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
                <a
                  href={publicPath}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-claro-blue hover:bg-blue-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => void onRefreshShare(s)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
                  Refresh data
                </button>
                <button
                  type="button"
                  onClick={() => void onToggleSync(s)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {isLive ? "Lock snapshot" : "Enable live-sync"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => onRequestRevoke(s)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  Revoke
                </button>
              </div>
            </div>
          </article>
        );
      })}

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke emergency card?"
        message={`Stop anyone with "${revokeTarget?.label ?? "this card"}" from viewing it?`}
        confirmLabel="Revoke"
        onCancel={onCancelRevoke}
        onConfirm={() => void onConfirmRevoke()}
      />
    </div>
  );
}
