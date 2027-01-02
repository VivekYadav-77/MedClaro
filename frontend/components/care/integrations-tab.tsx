"use client";

import { FormEvent, useRef, useState } from "react";
import { Loader2, Plus, ShieldCheck, Trash2, Upload, Watch } from "lucide-react";
import {
  CareCard,
  CareEmpty,
  CareField,
  careInputClass,
  extractCareError,
  formatShortDate
} from "@/components/care/care-primitives";
import {
  futureApi,
  type EcosystemAuditEvent,
  type WearableDailySummary,
  type WearableStrategy
} from "@/lib/future-api";

export function WearablesTab({
  token,
  wearableStrategy,
  wearableSummaries,
  auditEvents,
  onRefresh,
  onBanner
}: {
  token: string;
  wearableStrategy: WearableStrategy | null;
  wearableSummaries: WearableDailySummary[];
  auditEvents: EcosystemAuditEvent[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const csvRef = useRef<HTMLInputElement | null>(null);
  const [recordedOn, setRecordedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [steps, setSteps] = useState("");
  const [sleepHours, setSleepHours] = useState("");
  const [heartRate, setHeartRate] = useState("");
  const [spo2, setSpo2] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [activeMins, setActiveMins] = useState("");
  const [savingSummary, setSavingSummary] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);

  async function handleSaveSummary(e: FormEvent) {
    e.preventDefault();
    setSavingSummary(true);
    try {
      await futureApi.saveWearableSummary(
        {
          recorded_on: recordedOn,
          steps: steps ? Number(steps) : null,
          sleep_hours: sleepHours || null,
          resting_heart_rate: heartRate ? Number(heartRate) : null,
          spo2_percent: spo2 || null,
          weight_kg: weightKg || null,
          active_minutes: activeMins ? Number(activeMins) : null,
          source: "manual"
        },
        token
      );
      setSteps("");
      setSleepHours("");
      setHeartRate("");
      setSpo2("");
      setWeightKg("");
      setActiveMins("");
      await onRefresh();
      onBanner({ tone: "success", text: "Wearable daily summary saved to your Timeline." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save wearable summary.") });
    } finally {
      setSavingSummary(false);
    }
  }

  async function handleCsvUpload(file?: File | null) {
    if (!file) return;
    setImportingCsv(true);
    try {
      const res = await futureApi.importWearableCsvFile(file, token);
      await onRefresh();
      onBanner({
        tone: res.errors.length && res.imported + res.updated === 0 ? "error" : "success",
        text: `CSV processed: ${res.imported} imported, ${res.updated} updated${res.errors.length ? `, ${res.errors.length} issue(s)` : ""}.`
      });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "CSV import failed.") });
    } finally {
      setImportingCsv(false);
      if (csvRef.current) csvRef.current.value = "";
    }
  }

  const avgs = wearableStrategy?.weekly_averages;
  const stepPoints = [...wearableSummaries]
    .filter((s) => s.steps !== null)
    .slice(0, 14)
    .reverse();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-claro-ink">
            <Watch className="h-5 w-5 text-claro-blue" aria-hidden />
            Wearables &amp; Daily Summaries
          </h2>
          <p className="text-xs text-slate-500">
            Log daily steps, sleep, resting heart rate, oxygen, weight, and active minutes — or import a CSV export.
          </p>
        </div>
        <div>
          <input
            ref={csvRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={importingCsv}
            onClick={() => csvRef.current?.click()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {importingCsv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Import CSV
          </button>
        </div>
      </div>

      {/* 7-Day Averages */}
      <div className="grid gap-3 sm:grid-cols-4">
        <StatBox label="Avg steps (7d)" value={avgs?.avg_steps != null ? avgs.avg_steps.toLocaleString() : "—"} />
        <StatBox label="Avg sleep (7d)" value={avgs?.avg_sleep_hours != null ? `${avgs.avg_sleep_hours}h` : "—"} />
        <StatBox label="Resting HR (7d)" value={avgs?.avg_resting_heart_rate != null ? `${avgs.avg_resting_heart_rate} bpm` : "—"} />
        <StatBox label="Avg SpO2 (7d)" value={avgs?.avg_spo2_percent != null ? `${avgs.avg_spo2_percent}%` : "—"} />
      </div>

      {stepPoints.length >= 2 ? (
        <CareCard>
          <p className="text-xs font-semibold text-slate-600">Recent daily steps</p>
          <StepSparkline points={stepPoints} />
        </CareCard>
      ) : null}

      <CareCard>
        <form onSubmit={(e) => void handleSaveSummary(e)} className="space-y-3">
          <p className="text-sm font-semibold text-claro-ink">Log daily summary</p>
          <div className="grid gap-3 sm:grid-cols-4">
            <CareField label="Date">
              <input type="date" required className={careInputClass} value={recordedOn} onChange={(e) => setRecordedOn(e.target.value)} />
            </CareField>
            <CareField label="Steps">
              <input type="number" min={0} className={careInputClass} placeholder="e.g. 7500" value={steps} onChange={(e) => setSteps(e.target.value)} />
            </CareField>
            <CareField label="Sleep (hrs)">
              <input type="number" step="0.1" min={0} max={24} className={careInputClass} placeholder="e.g. 7.2" value={sleepHours} onChange={(e) => setSleepHours(e.target.value)} />
            </CareField>
            <CareField label="Resting HR (bpm)">
              <input type="number" min={25} max={240} className={careInputClass} placeholder="e.g. 66" value={heartRate} onChange={(e) => setHeartRate(e.target.value)} />
            </CareField>
            <CareField label="SpO2 (%)">
              <input type="number" step="0.1" min={50} max={100} className={careInputClass} placeholder="e.g. 98" value={spo2} onChange={(e) => setSpo2(e.target.value)} />
            </CareField>
            <CareField label="Weight (kg)">
              <input type="number" step="0.1" min={1} max={350} className={careInputClass} placeholder="e.g. 72" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </CareField>
            <CareField label="Active mins">
              <input type="number" min={0} max={1440} className={careInputClass} placeholder="e.g. 40" value={activeMins} onChange={(e) => setActiveMins(e.target.value)} />
            </CareField>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={savingSummary}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {savingSummary ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Save day
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            CSV columns supported: <code>date, steps, sleep_hours, resting_heart_rate, spo2_percent, weight_kg, active_minutes</code>
          </p>
        </form>
      </CareCard>

      {wearableSummaries.length ? (
        <div className="space-y-2">
          {wearableSummaries.slice(0, 10).map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs">
              <span className="font-semibold text-claro-ink">{formatShortDate(s.recorded_on)}</span>
              <span className="text-slate-600">
                {[
                  s.steps != null ? `${s.steps.toLocaleString()} steps` : null,
                  s.sleep_hours ? `${s.sleep_hours}h sleep` : null,
                  s.resting_heart_rate != null ? `${s.resting_heart_rate} bpm` : null,
                  s.spo2_percent ? `${s.spo2_percent}% SpO2` : null,
                  s.weight_kg ? `${s.weight_kg} kg` : null
                ]
                  .filter(Boolean)
                  .join(" · ") || "Reading logged"}
              </span>
              <button
                type="button"
                onClick={() => void futureApi.deleteWearableSummary(s.id, token).then(onRefresh)}
                aria-label="Delete wearable entry"
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <CareEmpty text="No wearable summaries logged yet. Add a day above or upload a CSV export to track your 7-day trends." />
      )}

      {auditEvents.length ? (
        <CareCard>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-claro-ink">
            <ShieldCheck className="h-4 w-4 text-claro-mint" aria-hidden />
            Recent Care Activity
          </p>
          <ul className="mt-3 divide-y divide-slate-100 text-xs">
            {auditEvents.slice(0, 8).map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-slate-700">{ev.summary}</span>
                <span className="text-slate-400">{formatShortDate(ev.created_at)}</span>
              </li>
            ))}
          </ul>
        </CareCard>
      ) : null}
    </div>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-claro-ink">{value}</p>
    </div>
  );
}

function StepSparkline({ points }: { points: WearableDailySummary[] }) {
  const ordered = [...points].sort(
    (a, b) => new Date(a.recorded_on).getTime() - new Date(b.recorded_on).getTime()
  );
  const values = ordered.map((p) => p.steps ?? 0);
  const min = Math.min(...values);
  const max = Math.max(...values, 1000);
  const span = Math.max(max - min, 500);
  const width = 560;
  const height = 96;
  const padX = 18;
  const padY = 16;
  const coords = ordered.map((p, i) => ({
    date: p.recorded_on,
    value: p.steps ?? 0,
    x: padX + (i / Math.max(ordered.length - 1, 1)) * (width - padX * 2),
    y: height - padY - (((p.steps ?? 0) - min) / span) * (height - padY * 2)
  }));
  const poly = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const first = ordered[0];
  const last = ordered[ordered.length - 1];

  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
        <span>Range: {min.toLocaleString()} – {max.toLocaleString()} steps</span>
        <span>{ordered.length} days</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-24 w-full" role="img" aria-label="Daily steps chart">
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#e2e8f0" strokeWidth="1" />
        <polyline fill="none" stroke="#1f6feb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={poly} />
        {coords.map((c) => (
          <circle key={c.date} cx={c.x} cy={c.y} r="4.5" fill="#ffffff" stroke="#1f6feb" strokeWidth="2.5">
            <title>{`${formatShortDate(c.date)}: ${c.value.toLocaleString()} steps`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
        <span>{formatShortDate(first.recorded_on)} ({(first.steps ?? 0).toLocaleString()})</span>
        <span>{formatShortDate(last.recorded_on)} ({(last.steps ?? 0).toLocaleString()})</span>
      </div>
    </div>
  );
}
