"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Database, HardDrive, Loader2, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { adminApi, type AdminSystemHealth } from "@/lib/admin-api";
import { useSession } from "@/lib/session";

export default function AdminSystemHealthPage() {
  const { token } = useSession();
  const [data, setData] = useState<AdminSystemHealth | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    adminApi
      .systemHealth(token)
      .then(setData)
      .finally(() => setLoading(false));
  }, [token]);

  if (loading || !data) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Checking system health...
      </div>
    );
  }

  const mb = (data.storage.total_bytes / (1024 * 1024)).toFixed(2);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Operations</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">System &amp; AI Health</h1>
        <p className="mt-1 text-sm text-slate-600">
          Live infrastructure readiness flags. Secret API keys are never exposed to the browser.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
            <Database className="h-4 w-4 text-claro-blue" aria-hidden />
            Database
          </div>
          <p className="mt-3 text-2xl font-semibold capitalize text-emerald-700">{data.database.status}</p>
          <p className="mt-1 text-xs text-slate-500">Engine: {data.database.engine}</p>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
            <HardDrive className="h-4 w-4 text-claro-mint" aria-hidden />
            Media Storage
          </div>
          <p className="mt-3 text-2xl font-semibold text-claro-ink">{mb} MB</p>
          <p className="mt-1 text-xs text-slate-500">{data.storage.file_count} file(s) stored</p>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
            <ShieldCheck className="h-4 w-4 text-indigo-600" aria-hidden />
            Default Django Admin
          </div>
          <p className="mt-3 text-2xl font-semibold text-emerald-700">
            {data.security.django_default_admin_disabled ? "Disabled" : "Enabled"}
          </p>
          <p className="mt-1 text-xs text-slate-500">Replaced by MedClaro Admin Console</p>
        </section>
      </div>

      {/* Security Flags */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-claro-ink">Security Flags</h2>
        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <FlagRow label="DEBUG mode" ok={!data.security.debug} value={data.security.debug ? "True (local only)" : "False"} />
          <FlagRow label="SSL redirect" ok={data.security.secure_ssl_redirect} value={String(data.security.secure_ssl_redirect)} />
          <FlagRow label="Secure session cookie" ok={data.security.session_cookie_secure} value={String(data.security.session_cookie_secure)} />
          <FlagRow label="HSTS seconds" ok={data.security.hsts_seconds > 0} value={String(data.security.hsts_seconds)} />
        </div>
      </section>

      {/* Gemini Module Readiness */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
          <Sparkles className="h-4 w-4 text-claro-blue" aria-hidden />
          Gemini AI Module Readiness
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.gemini_modules.map((mod) => (
            <div key={mod.module} className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold capitalize text-claro-ink">
                  {mod.module.replaceAll("_", " ")}
                </span>
                {mod.configured ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
                ) : (
                  <XCircle className="h-4 w-4 text-slate-400" aria-hidden />
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{mod.model}</p>
              <p className="mt-0.5 text-[10px] font-medium text-slate-400">
                {mod.configured ? "Key configured" : "Using fallback / missing"}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function FlagRow({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3.5 py-3">
      <p className="text-slate-500">{label}</p>
      <p className={`mt-1 font-semibold ${ok ? "text-emerald-700" : "text-amber-700"}`}>{value}</p>
    </div>
  );
}
