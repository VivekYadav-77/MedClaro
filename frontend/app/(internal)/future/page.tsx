"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock, Loader2, ShieldCheck } from "lucide-react";
import { futureApi, type EcosystemStatus } from "@/lib/future-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  integrated: { label: "Integrated", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  active: { label: "Active", cls: "bg-blue-50 text-claro-blue ring-blue-200" },
  manual_ready: { label: "Manual / CSV live", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  partner_pending: { label: "Partner API pending", cls: "bg-slate-100 text-slate-600 ring-slate-200" }
};

export default function FutureModulesPage() {
  const { token, isReady } = useSession();
  const [data, setData] = useState<EcosystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isReady || !token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    futureApi
      .status(token)
      .then(setData)
      .catch(() => setError("Could not load live ecosystem status."))
      .finally(() => setLoading(false));
  }, [isReady, token]);

  return (
    <main className="min-h-screen bg-claro-background">
      <section className="border-b border-claro-border bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-claro-mint">
              Ecosystem Status
            </p>
            <h1 className="mt-2 text-3xl font-semibold text-claro-ink">
              All 15 MedClaro Modules — Live Integration Map
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
              Every module from the original ecosystem plan is now connected to the core workspace. External hospital EHR, pharmacy refill, and wearable OAuth sync stay clearly labeled as partner-pending until API credentials are configured.
            </p>
          </div>
          <Link
            href="/care"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Open Care Center
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-6 py-8">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading live module status...
          </div>
        ) : error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">{error}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(data?.modules ?? []).map((mod) => {
              const badge = STATUS_BADGES[mod.status] ?? {
                label: mod.status.replaceAll("_", " "),
                cls: "bg-slate-100 text-slate-600 ring-slate-200"
              };
              return (
                <article
                  key={mod.module_key}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold capitalize text-claro-ink">
                        {mod.module_key.replaceAll("_", " ")}
                      </h2>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1",
                          badge.cls
                        )}
                      >
                        {mod.status === "partner_pending" ? (
                          <Clock className="h-3 w-3" aria-hidden />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" aria-hidden />
                        )}
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{mod.user_value}</p>
                    {mod.release_notes[0] ? (
                      <p className="mt-2 text-xs text-slate-500">{mod.release_notes[0]}</p>
                    ) : null}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                    <span className="text-xs font-medium text-slate-500">
                      {mod.record_count} record(s)
                    </span>
                    <Link
                      href={mod.href}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue hover:underline"
                    >
                      Open module
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <div className="mt-8 flex items-start gap-2.5 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-xs leading-5 text-slate-700">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-claro-blue" aria-hidden />
          <p>
            All modules remain owner-scoped and consent-controlled. Insurance and doctor contacts appear on Emergency QR cards <strong>only</strong> when you explicitly opt in.
          </p>
        </div>
      </div>
    </main>
  );
}
