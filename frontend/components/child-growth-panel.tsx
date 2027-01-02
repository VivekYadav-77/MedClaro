"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { Baby, Loader2, Plus, Syringe, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import {
  CareCard,
  CareEmpty,
  CareField,
  careInputClass,
  extractCareError,
  formatShortDate
} from "@/components/care/care-primitives";
import { futureApi, type ChildGrowthMeasurement, type ChildGrowthProfile } from "@/lib/future-api";

export function ChildGrowthPanel({
  token,
  profiles,
  onRefresh,
  onBanner
}: {
  token: string;
  profiles: ChildGrowthProfile[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [childModalOpen, setChildModalOpen] = useState(false);
  const [measureTarget, setMeasureTarget] = useState<ChildGrowthProfile | null>(null);
  const [saving, setSaving] = useState(false);

  const [childName, setChildName] = useState("");
  const [dob, setDob] = useState("");
  const [sex, setSex] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [pediatrician, setPediatrician] = useState("");

  const [measuredOn, setMeasuredOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [headCm, setHeadCm] = useState("");

  async function handleCreateChild(e: FormEvent) {
    e.preventDefault();
    if (!childName.trim() || !dob) return;
    setSaving(true);
    try {
      await futureApi.createChild(
        {
          child_name: childName.trim(),
          date_of_birth: dob,
          sex,
          blood_group: bloodGroup,
          pediatrician: pediatrician.trim()
        },
        token
      );
      setChildModalOpen(false);
      setChildName("");
      setDob("");
      setSex("");
      setBloodGroup("");
      setPediatrician("");
      await onRefresh();
      onBanner({ tone: "success", text: "Child profile created." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not create child profile.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleAddMeasurement(e: FormEvent) {
    e.preventDefault();
    if (!measureTarget) return;
    setSaving(true);
    try {
      await futureApi.addChildMeasurement(
        measureTarget.id,
        {
          measured_on: measuredOn,
          height_cm: heightCm || null,
          weight_kg: weightKg || null,
          head_circumference_cm: headCm || null
        },
        token
      );
      setMeasureTarget(null);
      setHeightCm("");
      setWeightKg("");
      setHeadCm("");
      await onRefresh();
      onBanner({ tone: "success", text: "Growth measurement added and synced to Timeline." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save measurement.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-claro-ink">Child Growth Tracker</h2>
          <p className="text-xs text-slate-500">
            Track height, weight, head circumference, and pediatric visits. Percentile discussion stays with your pediatrician.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setChildModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add child
        </button>
      </div>

      {profiles.length ? (
        <div className="space-y-4">
          {profiles.map((child) => {
            const sortedDesc = [...child.measurements].sort(
              (a, b) => new Date(b.measured_on).getTime() - new Date(a.measured_on).getTime()
            );
            const chartPoints = [...sortedDesc].reverse();
            return (
              <CareCard key={child.id} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">
                      <Baby className="h-5 w-5" aria-hidden />
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-claro-ink">{child.child_name}</h3>
                      <p className="text-xs text-slate-500">
                        Born {formatShortDate(child.date_of_birth)}
                        {child.blood_group ? ` · Blood ${child.blood_group}` : ""}
                        {child.pediatrician ? ` · Dr: ${child.pediatrician}` : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-2 text-[11px]">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                          {child.measurements.length} measurement(s)
                        </span>
                        <Link
                          href="/care?tab=vaccinations"
                          className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-claro-blue hover:bg-blue-100"
                        >
                          <Syringe className="h-3 w-3" aria-hidden />
                          {child.vaccination_count} vaccine(s)
                        </Link>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMeasureTarget(child)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      Log growth
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void futureApi.deleteChild(child.id, token).then(() => {
                          onBanner({ tone: "success", text: `Removed profile for ${child.child_name}.` });
                          return onRefresh();
                        })
                      }
                      aria-label={`Delete ${child.child_name}`}
                      className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>

                {chartPoints.length >= 2 ? (
                  <GrowthMiniChart points={chartPoints} />
                ) : null}

                {sortedDesc.length ? (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5">
                    <div className="flex items-center justify-between py-2 text-[11px] font-medium text-slate-400">
                      <span>Recorded readings</span>
                      <span>Newest first</span>
                    </div>
                    {sortedDesc.slice(0, 8).map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <span className="font-semibold text-slate-800">{formatShortDate(m.measured_on)}</span>
                        <span className="text-slate-600">
                          {[
                            m.height_cm ? `Height: ${m.height_cm} cm` : null,
                            m.weight_kg ? `Weight: ${m.weight_kg} kg` : null,
                            m.head_circumference_cm ? `Head: ${m.head_circumference_cm} cm` : null
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void futureApi.deleteChildMeasurement(child.id, m.id, token).then(onRefresh)
                          }
                          aria-label="Delete measurement"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No measurements yet — click &ldquo;Log growth&rdquo; to add the first reading.</p>
                )}
              </CareCard>
            );
          })}
        </div>
      ) : (
        <CareEmpty
          text="No child profiles yet. Add a child to track growth measurements, charts, and pediatric vaccines together."
          action={
            <button
              type="button"
              onClick={() => setChildModalOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add child profile
            </button>
          }
        />
      )}

      <Modal title="Add child profile" open={childModalOpen} onClose={() => setChildModalOpen(false)}>
        <form onSubmit={(e) => void handleCreateChild(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Child name">
              <input required className={careInputClass} placeholder="e.g. Aarav" value={childName} onChange={(e) => setChildName(e.target.value)} />
            </CareField>
            <CareField label="Date of birth">
              <input required type="date" className={careInputClass} value={dob} onChange={(e) => setDob(e.target.value)} />
            </CareField>
            <CareField label="Sex (optional)">
              <input className={careInputClass} placeholder="Optional" value={sex} onChange={(e) => setSex(e.target.value)} />
            </CareField>
            <CareField label="Blood group (optional)">
              <input className={careInputClass} placeholder="e.g. O+" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} />
            </CareField>
          </div>
          <CareField label="Pediatrician / clinic (optional)">
            <input className={careInputClass} placeholder="e.g. Dr. Nair, Sunshine Kids" value={pediatrician} onChange={(e) => setPediatrician(e.target.value)} />
          </CareField>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setChildModalOpen(false)} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save profile
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={`Log growth for ${measureTarget?.child_name ?? ""}`}
        open={Boolean(measureTarget)}
        onClose={() => setMeasureTarget(null)}
      >
        <form onSubmit={(e) => void handleAddMeasurement(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Measured on">
              <input required type="date" className={careInputClass} value={measuredOn} onChange={(e) => setMeasuredOn(e.target.value)} />
            </CareField>
            <CareField label="Height (cm)">
              <input type="number" step="0.1" className={careInputClass} placeholder="e.g. 102.5" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
            </CareField>
            <CareField label="Weight (kg)">
              <input type="number" step="0.1" className={careInputClass} placeholder="e.g. 16.4" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </CareField>
            <CareField label="Head circumference (cm, optional)">
              <input type="number" step="0.1" className={careInputClass} placeholder="e.g. 49.0" value={headCm} onChange={(e) => setHeadCm(e.target.value)} />
            </CareField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMeasureTarget(null)} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save reading
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function GrowthMiniChart({ points }: { points: ChildGrowthMeasurement[] }) {
  const ordered = [...points].sort(
    (a, b) => new Date(a.measured_on).getTime() - new Date(b.measured_on).getTime()
  );
  const heightSeries = ordered
    .filter((p) => p.height_cm !== null && p.height_cm !== "")
    .map((p) => ({ date: p.measured_on, value: Number(p.height_cm) }))
    .filter((p) => !Number.isNaN(p.value));
  const weightSeries = ordered
    .filter((p) => p.weight_kg !== null && p.weight_kg !== "")
    .map((p) => ({ date: p.measured_on, value: Number(p.weight_kg) }))
    .filter((p) => !Number.isNaN(p.value));

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {heightSeries.length >= 2 ? (
        <MetricTrendCard
          title="Height trend (cm)"
          unit="cm"
          color="#0f766e"
          series={heightSeries}
          ariaLabel="Child height trend"
        />
      ) : null}
      {weightSeries.length >= 2 ? (
        <MetricTrendCard
          title="Weight trend (kg)"
          unit="kg"
          color="#1f6feb"
          series={weightSeries}
          ariaLabel="Child weight trend"
        />
      ) : null}
    </div>
  );
}

function MetricTrendCard({
  title,
  unit,
  color,
  series,
  ariaLabel
}: {
  title: string;
  unit: string;
  color: string;
  series: { date: string; value: number }[];
  ariaLabel: string;
}) {
  const w = 280;
  const h = 76;
  const padX = 14;
  const padY = 14;
  const vals = series.map((s) => s.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(max - min, 0.5);
  const coords = series.map((s, i) => ({
    ...s,
    x: padX + (i / Math.max(series.length - 1, 1)) * (w - padX * 2),
    y: h - padY - ((s.value - min) / span) * (h - padY * 2)
  }));
  const poly = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const first = series[0];
  const last = series[series.length - 1];

  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-slate-600">{title}</p>
        <p className="text-[11px] text-slate-500">
          {min.toFixed(1)}–{max.toFixed(1)} {unit}
        </p>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="mt-1.5 h-[76px] w-full" role="img" aria-label={ariaLabel}>
        <polyline fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={poly} />
        {coords.map((c, idx) => (
          <g key={`${c.date}-${idx}`}>
            <circle cx={c.x} cy={c.y} r="4" fill="#ffffff" stroke={color} strokeWidth="2.2">
              <title>{`${formatShortDate(c.date)}: ${c.value} ${unit}`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>
          {formatShortDate(first.date)} ({first.value} {unit})
        </span>
        <span>
          {formatShortDate(last.date)} ({last.value} {unit})
        </span>
      </div>
    </div>
  );
}
