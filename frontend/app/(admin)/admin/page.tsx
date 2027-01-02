"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Building2,
  FileText,
  Loader2,
  QrCode,
  ShieldCheck,
  Users
} from "lucide-react";
import { adminApi, type AdminOverview } from "@/lib/admin-api";
import { useSession } from "@/lib/session";

export default function AdminOverviewPage() {
  const { token } = useSession();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;
    adminApi
      .overview(token)
      .then(setData)
      .catch(() => setError("Could not load admin overview metrics."))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading platform overview...
      </div>
    );
  }

  if (error || !data) {
    return (
      <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
        {error || "No data available."}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
            Platform Governance
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            Admin Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Aggregate platform metrics only — private patient documents and medical records are never exposed here.
          </p>
        </div>
        <Link
          href="/admin/future-scope"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Building2 className="h-4 w-4" aria-hidden />
          Manage Future Scope
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>

      {/* Top KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard icon={Users} tone="bg-blue-50 text-claro-blue" label="Total Users" value={data.users.total} sub={`${data.users.active_7d} active (7d) · ${data.users.staff_count} staff`} />
        <KpiCard icon={FileText} tone="bg-emerald-50 text-claro-mint" label="Vault Documents" value={data.platform.documents_total} sub={`${data.platform.report_analyses_completed} reports · ${data.platform.prescription_analyses_completed} Rx analyzed`} />
        <KpiCard icon={Activity} tone="bg-indigo-50 text-indigo-600" label="Family Circles" value={data.platform.family_circles_active} sub="Active collaborative circles" />
        <KpiCard icon={QrCode} tone="bg-rose-50 text-claro-rose" label="Emergency QR Cards" value={data.platform.emergency_shares_active} sub="Active, non-expired links" />
      </div>

      {/* Future Scope Highlight Card */}
      <section className="flex flex-col gap-4 rounded-3xl border border-amber-200 bg-amber-50/70 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-500 text-white">
            <Building2 className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-base font-semibold text-amber-950">
              Hospitals &amp; Pharmacy isolated in Future Scope
            </h2>
            <p className="mt-1 text-sm text-amber-900/85">
              Hidden from all common-user navigation and blocked with <code>403 Forbidden</code> on non-admin API requests. Currently tracking {data.future_scope.partner_boundaries} integration boundaries and {data.future_scope.partner_records} planning record(s).
            </p>
          </div>
        </div>
        <Link
          href="/admin/future-scope"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700"
        >
          Open Future Scope
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </section>

      {/* Care Modules + Documents Breakdown */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-claro-ink">Care Center Adoption</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            {Object.entries(data.care_modules).map(([key, count]) => (
              <div key={key} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
                <span className="capitalize text-slate-600">{key.replaceAll("_", " ")}</span>
                <span className="font-bold text-claro-ink">{count}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-claro-ink">Documents by Type</h2>
          {data.platform.documents_by_type.length ? (
            <div className="mt-4 space-y-2.5">
              {data.platform.documents_by_type.map((row) => (
                <div key={row.document_type} className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                  <span className="font-medium capitalize text-slate-700">
                    {row.document_type.replaceAll("_", " ")}
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-bold text-claro-ink ring-1 ring-slate-200">
                    {row.count}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500">No documents uploaded yet.</p>
          )}
        </section>
      </div>

      {/* Recent Users + Admin Logs */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-claro-ink">Recent Accounts</h2>
            <Link href="/admin/users" className="text-xs font-semibold text-claro-blue hover:underline">
              View all ›
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-slate-100 text-xs">
            {data.recent_users.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-claro-ink">{u.username}</p>
                  <p className="truncate text-slate-500">{u.email || "No email"}</p>
                </div>
                <span
                  className={
                    u.is_staff
                      ? "rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700"
                      : "rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600"
                  }
                >
                  {u.is_staff ? "Admin" : "User"}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-claro-ink">
              <ShieldCheck className="h-4 w-4 text-claro-mint" aria-hidden />
              Recent Admin Actions
            </h2>
            <Link href="/admin/audit" className="text-xs font-semibold text-claro-blue hover:underline">
              Audit log ›
            </Link>
          </div>
          {data.recent_admin_logs.length ? (
            <ul className="mt-3 divide-y divide-slate-100 text-xs">
              {data.recent_admin_logs.map((log) => (
                <li key={log.id} className="py-2.5">
                  <p className="text-slate-800">{log.summary}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {log.actor} · {new Date(log.created_at).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-slate-500">No admin mutations recorded yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  tone,
  label,
  value,
  sub
}: {
  icon: typeof Users;
  tone: string;
  label: string;
  value: number;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span className={`grid h-9 w-9 place-items-center rounded-xl ${tone}`}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold text-claro-ink">{value}</p>
      <p className="mt-1 text-[11px] text-slate-500">{sub}</p>
    </div>
  );
}
