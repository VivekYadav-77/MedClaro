"use client";

import { FormEvent, useState } from "react";
import { HeartPulse, Loader2, LockKeyhole, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import {
  CareCard,
  CareEmpty,
  CareField,
  careInputClass,
  extractCareError,
  formatShortDate
} from "@/components/care/care-primitives";
import { futureApi, type WomensHealthRecord } from "@/lib/future-api";
import { cn } from "@/lib/ui";

const RECORD_TYPES: Array<{ value: WomensHealthRecord["record_type"]; label: string }> = [
  { value: "period", label: "Period" },
  { value: "pregnancy", label: "Pregnancy" },
  { value: "pcos", label: "PCOS" },
  { value: "menopause", label: "Menopause" },
  { value: "iron", label: "Iron" },
  { value: "calcium", label: "Calcium" }
];

const QUICK_SYMPTOMS = ["fatigue", "cramps", "bloating", "headache", "hot flashes", "mood change"];

export function WomensHealthTab({
  token,
  records,
  onRefresh,
  onBanner
}: {
  token: string;
  records: WomensHealthRecord[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [recordType, setRecordType] = useState<WomensHealthRecord["record_type"]>("period");
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cycleDay, setCycleDay] = useState("");
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [notes, setNotes] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await futureApi.createWomensHealth(
        {
          record_type: recordType,
          record_date: recordDate,
          cycle_day: cycleDay ? Number(cycleDay) : null,
          symptoms,
          notes: notes.trim()
        },
        token
      );
      setModalOpen(false);
      setCycleDay("");
      setSymptoms([]);
      setNotes("");
      await onRefresh();
      onBanner({ tone: "success", text: "Women's health entry saved privately." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save entry.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await futureApi.deleteWomensHealth(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Entry deleted." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not delete entry.") });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-claro-ink">Women&rsquo;s Health</h2>
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <LockKeyhole className="h-3.5 w-3.5 text-claro-mint" aria-hidden />
            Strictly private to your account. Educational discussion prompts only.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Log entry
        </button>
      </div>

      {records.length ? (
        <div className="space-y-3">
          {records.map((rec) => (
            <CareCard key={rec.id} className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-claro-rose">
                    <HeartPulse className="h-4 w-4" aria-hidden />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold capitalize text-claro-ink">
                        {rec.record_type.replaceAll("_", " ")}
                      </h3>
                      <span className="text-xs text-slate-500">{formatShortDate(rec.record_date)}</span>
                      {rec.cycle_day ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          Day {rec.cycle_day}
                        </span>
                      ) : null}
                    </div>
                    {rec.symptoms.length ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {rec.symptoms.map((sym) => (
                          <span key={sym} className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700">
                            {sym}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {rec.notes ? <p className="mt-1.5 text-xs text-slate-600">{rec.notes}</p> : null}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === rec.id}
                  onClick={() => void handleDelete(rec.id)}
                  aria-label="Delete entry"
                  className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {rec.doctor_discussion_points.length ? (
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Discussion prompts
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                    {rec.doctor_discussion_points.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CareCard>
          ))}
        </div>
      ) : (
        <CareEmpty
          text="No entries logged yet. Track cycle dates, pregnancy notes, PCOS, menopause, iron, or calcium markers with lab-aware doctor prompts."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Log first entry
            </button>
          }
        />
      )}

      <Modal title="Log women's health entry" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Category">
              <select
                className={careInputClass}
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as WomensHealthRecord["record_type"])}
              >
                {RECORD_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </CareField>
            <CareField label="Date">
              <input
                required
                type="date"
                className={careInputClass}
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
              />
            </CareField>
          </div>
          <CareField label="Cycle day (optional)">
            <input
              type="number"
              min={1}
              max={120}
              className={careInputClass}
              placeholder="e.g. 14"
              value={cycleDay}
              onChange={(e) => setCycleDay(e.target.value)}
            />
          </CareField>
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-600">Symptoms (optional)</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_SYMPTOMS.map((sym) => {
                const active = symptoms.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() =>
                      setSymptoms((prev) =>
                        prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]
                      )
                    }
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium capitalize",
                      active ? "border-rose-300 bg-rose-50 text-rose-700" : "border-slate-200 text-slate-600"
                    )}
                  >
                    {sym}
                  </button>
                );
              })}
            </div>
          </div>
          <CareField label="Notes (optional)">
            <textarea
              className={careInputClass}
              rows={2}
              placeholder="Observations, supplements, or questions for your clinician"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </CareField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save entry
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
