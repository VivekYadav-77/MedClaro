"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { adminApi, type AdminAuditEntry } from "@/lib/admin-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

export default function AdminAuditLogsPage() {
  const { token } = useSession();
  const [entries, setEntries] = useState<AdminAuditEntry[]>([]);
  const [source, setSource] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setEntries(await adminApi.auditLogs(token, { source, q: query.trim() || undefined }));
    } finally {
      setLoading(false);
    }
  }, [token, source, query]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Traceability</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">Audit Logs</h1>
        <p className="mt-1 text-sm text-slate-600">
          Combined feed of admin governance actions and ecosystem events (including future-scope partner updates).
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by actor, module, or summary..."
            className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-claro-blue focus:outline-none"
          />
        </div>
        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700"
        >
          <option value="all">All sources</option>
          <option value="admin">Admin actions</option>
          <option value="ecosystem">Ecosystem events</option>
        </select>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading logs...
          </div>
        ) : entries.length ? (
          <ul className="divide-y divide-slate-100">
            {entries.map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                        ev.source === "admin"
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {ev.source}
                    </span>
                    <span className="font-semibold text-claro-ink">@{ev.actor}</span>
                    <span className="text-slate-400">· {ev.module} · {ev.action}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{ev.summary}</p>
                </div>
                <span className="text-slate-400">{new Date(ev.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-6 text-center text-sm text-slate-500">No audit entries match your filter.</p>
        )}
      </section>
    </div>
  );
}
