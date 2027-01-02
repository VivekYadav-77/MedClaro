"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { adminApi, type ReadinessPlan } from "@/lib/admin-api";
import { useSession } from "@/lib/session";

export default function AdminReadinessPage() {
  const { token } = useSession();
  const [plan, setPlan] = useState<ReadinessPlan | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    adminApi
      .readinessPlan(token)
      .then(setPlan)
      .finally(() => setLoading(false));
  }, [token]);

  if (loading || !plan) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading release readiness gates...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Launch Governance</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">Release Readiness</h1>
        <p className="mt-1 text-sm text-slate-600">
          Admin-only testing, security hardening, monitoring, and backup gates.
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-claro-ink">Release Checklist</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {plan.release_checklist.map((item) => (
            <div key={item.item} className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3.5 text-xs">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
              <div>
                <p className="font-semibold text-claro-ink">{item.item}</p>
                <p className="mt-0.5 uppercase text-slate-400">Owner: {item.owner}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
            <ShieldCheck className="h-4 w-4 text-claro-blue" aria-hidden />
            Security Hardening
          </h2>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-slate-600">
            {plan.security_hardening.checklist.map((item) => (
              <li key={item} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-claro-mint" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-claro-ink">Observability Events</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {plan.observability_plan.events.map((ev) => (
              <span key={ev} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                {ev.replaceAll("_", " ")}
              </span>
            ))}
          </div>
          <h3 className="mt-5 text-xs font-semibold uppercase text-slate-500">Environments</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {plan.deployment_plan.environments.map((env) => (
              <span key={env} className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-claro-blue">
                {env}
              </span>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
