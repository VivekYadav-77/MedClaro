"use client";

import { FormEvent, useState } from "react";
import { Check, Loader2, Plus, Syringe, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import {
  CareCard,
  CareEmpty,
  CareField,
  type VaultDocOption,
  careInputClass,
  extractCareError,
  formatShortDate
} from "@/components/care/care-primitives";
import { futureApi, type ChildGrowthProfile, type VaccinationRecord } from "@/lib/future-api";
import { cn } from "@/lib/ui";

const STATUS_STYLES: Record<VaccinationRecord["status"], string> = {
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  scheduled: "bg-blue-50 text-claro-blue ring-blue-200",
  overdue: "bg-rose-50 text-rose-700 ring-rose-200",
  skipped: "bg-slate-100 text-slate-600 ring-slate-200"
};

export function VaccinationsTab({
  token,
  records,
  childrenProfiles,
  docs,
  onRefresh,
  onBanner
}: {
  token: string;
  records: VaccinationRecord[];
  childrenProfiles: ChildGrowthProfile[];
  docs: VaultDocOption[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [vaccineName, setVaccineName] = useState("");
  const [doseLabel, setDoseLabel] = useState("");
  const [administeredOn, setAdministeredOn] = useState("");
  const [nextDueOn, setNextDueOn] = useState("");
  const [provider, setProvider] = useState("");
  const [childId, setChildId] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [notes, setNotes] = useState("");

  function resetForm() {
    setVaccineName("");
    setDoseLabel("");
    setAdministeredOn("");
    setNextDueOn("");
    setProvider("");
    setChildId("");
    setDocumentId("");
    setNotes("");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!vaccineName.trim()) return;
    setSaving(true);
    try {
      await futureApi.createVaccination(
        {
          vaccine_name: vaccineName.trim(),
          dose_label: doseLabel.trim(),
          administered_on: administeredOn || null,
          next_due_on: nextDueOn || null,
          provider: provider.trim(),
          child: childId ? Number(childId) : null,
          document_id: documentId ? Number(documentId) : null,
          notes: notes.trim()
        },
        token
      );
      setModalOpen(false);
      resetForm();
      await onRefresh();
      onBanner({ tone: "success", text: "Vaccination record saved and synced to your Timeline." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save vaccination record.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleMarkDone(id: number) {
    setBusyId(id);
    try {
      await futureApi.markVaccinationCompleted(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Marked as completed." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update vaccination.") });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await futureApi.deleteVaccination(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Vaccination record removed." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not remove vaccination.") });
    } finally {
      setBusyId(null);
    }
  }

  const certDocs = docs.filter((d) =>
    ["vaccination_certificate", "lab_report", "other"].includes(d.document_type)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-claro-ink">Vaccination Tracker</h2>
          <p className="text-xs text-slate-500">
            Track doses, due dates, pediatric vaccines, and Vault certificates in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add vaccine
        </button>
      </div>

      {records.length ? (
        <div className="space-y-3">
          {records.map((rec) => (
            <CareCard key={rec.id} className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-claro-blue">
                  <Syringe className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-claro-ink">{rec.vaccine_name}</h3>
                    {rec.dose_label ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {rec.dose_label}
                      </span>
                    ) : null}
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1",
                        STATUS_STYLES[rec.status]
                      )}
                    >
                      {rec.status}
                    </span>
                    {rec.child_name ? (
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                        {rec.child_name}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {rec.administered_on ? `Given: ${formatShortDate(rec.administered_on)}` : "Not yet given"}
                    {rec.next_due_on ? ` · Next due: ${formatShortDate(rec.next_due_on)}` : ""}
                    {rec.provider ? ` · ${rec.provider}` : ""}
                  </p>
                  {rec.reminder_rules[0] ? (
                    <p className="mt-1.5 text-xs text-slate-600">{rec.reminder_rules[0]}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {rec.status !== "completed" ? (
                  <button
                    type="button"
                    disabled={busyId === rec.id}
                    onClick={() => void handleMarkDone(rec.id)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    {busyId === rec.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Mark given
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busyId === rec.id}
                  onClick={() => void handleDelete(rec.id)}
                  aria-label={`Delete ${rec.vaccine_name}`}
                  className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </CareCard>
          ))}
        </div>
      ) : (
        <CareEmpty
          text="No vaccinations recorded yet. Add seasonal flu, tetanus, travel, or pediatric vaccines to get calm due-date reminders."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add first vaccine
            </button>
          }
        />
      )}

      <Modal title="Add vaccination record" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Vaccine name">
              <input
                required
                className={careInputClass}
                placeholder="e.g. Influenza, Tdap, Hep B"
                value={vaccineName}
                onChange={(e) => setVaccineName(e.target.value)}
              />
            </CareField>
            <CareField label="Dose (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. Annual, Booster, Dose 2"
                value={doseLabel}
                onChange={(e) => setDoseLabel(e.target.value)}
              />
            </CareField>
            <CareField label="Date given (optional)">
              <input
                type="date"
                className={careInputClass}
                value={administeredOn}
                onChange={(e) => setAdministeredOn(e.target.value)}
              />
            </CareField>
            <CareField label="Next due date (optional)">
              <input
                type="date"
                className={careInputClass}
                value={nextDueOn}
                onChange={(e) => setNextDueOn(e.target.value)}
              />
            </CareField>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Clinic / provider (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. City Family Clinic"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              />
            </CareField>
            {childrenProfiles.length ? (
              <CareField label="For child (optional)">
                <select className={careInputClass} value={childId} onChange={(e) => setChildId(e.target.value)}>
                  <option value="">Myself</option>
                  {childrenProfiles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.child_name}
                    </option>
                  ))}
                </select>
              </CareField>
            ) : null}
          </div>
          {certDocs.length ? (
            <CareField label="Link certificate from Medical Vault (optional)">
              <select className={careInputClass} value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
                <option value="">None</option>
                {certDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </CareField>
          ) : null}
          <CareField label="Notes (optional)">
            <textarea
              className={careInputClass}
              rows={2}
              placeholder="Batch number, reaction notes, or follow-up advice"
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
              Save record
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
