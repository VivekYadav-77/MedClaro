"use client";

import { FormEvent, useRef, useState } from "react";
import { Building2, Loader2, Plus, ShieldCheck, Trash2, Upload, Watch } from "lucide-react";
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
  type PartnerBoundary,
  type PartnerConnection,
  type WearableDailySummary,
  type WearableStrategy
} from "@/lib/future-api";
import { cn } from "@/lib/ui";

export function IntegrationsTab({
  token,
  wearableStrategy,
  wearableSummaries,
  boundaries,
  partnerConnections,
  auditEvents,
  onRefresh,
  onBanner
}: {
  token: string;
  wearableStrategy: WearableStrategy | null;
  wearableSummaries: WearableDailySummary[];
  boundaries: PartnerBoundary[];
  partnerConnections: PartnerConnection[];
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

  const [partnerType, setPartnerType] = useState<PartnerConnection["partner_type"]>("hospital");
  const [providerName, setProviderName] = useState("");
  const [partnerNotes, setPartnerNotes] = useState("");
  const [savingPartner, setSavingPartner] = useState(false);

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

  async function handleAddPartner(e: FormEvent) {
    e.preventDefault();
    if (!providerName.trim()) return;
    setSavingPartner(true);
    const boundary = boundaries.find((b) => b.partner_type === partnerType);
    try {
      await futureApi.createPartnerConnection(
        {
          partner_type: partnerType,
          provider_name: providerName.trim(),
          consent_scopes: boundary?.outbound_data ?? [],
          notes: partnerNotes.trim()
        },
        token
      );
      setProviderName("");
      setPartnerNotes("");
      await onRefresh();
      onBanner({ tone: "success", text: "Partner consent record added." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save partner connection.") });
    } finally {
      setSavingPartner(false);
    }
  }

  async function togglePartnerStatus(conn: PartnerConnection, next: PartnerConnection["status"]) {
    try {
      await futureApi.updatePartnerConnection(conn.id, { status: next }, token);
      await onRefresh();
      onBanner({ tone: "success", text: `${conn.provider_name} marked ${next}.` });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update partner status.") });
    }
  }

  const avgs = wearableStrategy?.weekly_averages;
  const stepPoints = [...wearableSummaries]
    .filter((s) => s.steps !== null)
    .slice(0, 14)
    .reverse();

  return (
    <div className="space-y-6">
      {/* Wearables Section */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-claro-ink">
              <Watch className="h-5 w-5 text-claro-blue" aria-hidden />
              Wearables &amp; Daily Summaries
            </h2>
            <p className="text-xs text-slate-500">
              Manual entry &amp; CSV import are live today. Direct Apple Health / Google Fit OAuth awaits partner credentials.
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
            {wearableSummaries.slice(0, 7).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs">
                <span className="font-semibold text-claro-ink">{formatShortDate(s.recorded_on)}</span>
                <span className="text-slate-600">
                  {[
                    s.steps != null ? `${s.steps.toLocaleString()} steps` : null,
                    s.sleep_hours ? `${s.sleep_hours}h sleep` : null,
                    s.resting_heart_rate != null ? `${s.resting_heart_rate} bpm` : null,
                    s.spo2_percent ? `${s.spo2_percent}% SpO2` : null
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
        ) : null}
      </div>

      {/* Partner Consent Ledger */}
      <div className="space-y-4 border-t border-slate-200 pt-6">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-claro-ink">
            <Building2 className="h-5 w-5 text-claro-mint" aria-hidden />
            Partner Consent Ledger
          </h2>
          <p className="text-xs text-slate-500">
            Track hospitals, pharmacies, appointment portals, and insurers you share records with. Document-scoped today; live partner API sync requires provider credentials.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {boundaries.map((b) => (
            <CareCard key={b.id} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold capitalize text-claro-ink">{b.partner_type}</h3>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Consent required
                </span>
              </div>
              <p className="text-xs leading-5 text-slate-600">{b.permission_boundary}</p>
            </CareCard>
          ))}
        </div>

        <CareCard>
          <form onSubmit={(e) => void handleAddPartner(e)} className="grid gap-3 sm:grid-cols-[160px_1fr_1fr_auto] sm:items-end">
            <CareField label="Partner type">
              <select
                className={careInputClass}
                value={partnerType}
                onChange={(e) => setPartnerType(e.target.value as PartnerConnection["partner_type"])}
              >
                <option value="hospital">Hospital</option>
                <option value="pharmacy">Pharmacy</option>
                <option value="appointment">Appointment</option>
                <option value="insurance">Insurance</option>
              </select>
            </CareField>
            <CareField label="Provider name">
              <input
                required
                className={careInputClass}
                placeholder="e.g. Apollo Clinic"
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
              />
            </CareField>
            <CareField label="Notes (optional)">
              <input
                className={careInputClass}
                placeholder="What was shared"
                value={partnerNotes}
                onChange={(e) => setPartnerNotes(e.target.value)}
              />
            </CareField>
            <button
              type="submit"
              disabled={savingPartner}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Add record
            </button>
          </form>
        </CareCard>

        {partnerConnections.length ? (
          <div className="space-y-2">
            {partnerConnections.map((conn) => (
              <div key={conn.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-claro-ink">{conn.provider_name}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 capitalize text-slate-600">{conn.partner_type}</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 font-semibold capitalize",
                        conn.status === "active"
                          ? "bg-emerald-50 text-emerald-700"
                          : conn.status === "paused"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-rose-50 text-rose-700"
                      )}
                    >
                      {conn.status}
                    </span>
                  </div>
                  {conn.notes ? <p className="mt-0.5 text-slate-500">{conn.notes}</p> : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {conn.status !== "paused" && conn.status !== "revoked" ? (
                    <button
                      type="button"
                      onClick={() => void togglePartnerStatus(conn, "paused")}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Pause
                    </button>
                  ) : null}
                  {conn.status !== "revoked" ? (
                    <button
                      type="button"
                      onClick={() => void togglePartnerStatus(conn, "revoked")}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Revoke
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void togglePartnerStatus(conn, "active")}
                      className="rounded-lg border border-emerald-200 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      Restore
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <CareEmpty text="No external partner sharing records logged yet." />
        )}
      </div>

      {auditEvents.length ? (
        <CareCard>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-claro-ink">
            <ShieldCheck className="h-4 w-4 text-claro-mint" aria-hidden />
            Recent Ecosystem Activity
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
  const values = points.map((p) => p.steps ?? 0);
  const max = Math.max(...values, 1000);
  const width = 520;
  const height = 80;
  const coords = values
    .map((v, i) => {
      const x = (i / Math.max(values.length - 1, 1)) * (width - 16) + 8;
      const y = height - 10 - (v / max) * (height - 20);
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-20 w-full" role="img" aria-label="Daily steps chart">
      <polyline fill="none" stroke="#1f6feb" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={coords} />
    </svg>
  );
}
