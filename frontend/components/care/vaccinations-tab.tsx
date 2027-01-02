"use client";

import { FormEvent, useRef, useState } from "react";
import { Check, Eye, FileCheck2, Loader2, Plus, Syringe, Trash2, Upload } from "lucide-react";
import { DocumentPreviewDrawer } from "@/components/analysis-helpers";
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
import { documentsApi } from "@/lib/api";
import { compressFileForUpload, formatFileSize } from "@/lib/file-compression";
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
  const certFileInputRef = useRef<HTMLInputElement | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ id: number; title: string } | null>(null);

  const [vaccineName, setVaccineName] = useState("");
  const [doseLabel, setDoseLabel] = useState("");
  const [administeredOn, setAdministeredOn] = useState("");
  const [nextDueOn, setNextDueOn] = useState("");
  const [provider, setProvider] = useState("");
  const [childId, setChildId] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [notes, setNotes] = useState("");

  // Inline certificate upload state
  const [showCertUpload, setShowCertUpload] = useState(false);
  const [certTitle, setCertTitle] = useState("");
  const [uploadingCert, setUploadingCert] = useState(false);
  const [certStatus, setCertStatus] = useState("");
  const [certError, setCertError] = useState("");
  const [localCertDocs, setLocalCertDocs] = useState<VaultDocOption[]>([]);

  function resetForm() {
    setVaccineName("");
    setDoseLabel("");
    setAdministeredOn("");
    setNextDueOn("");
    setProvider("");
    setChildId("");
    setDocumentId("");
    setNotes("");
    setShowCertUpload(false);
    setCertTitle("");
    setCertStatus("");
    setCertError("");
    if (certFileInputRef.current) certFileInputRef.current.value = "";
  }

  async function handleInlineCertUpload(picked?: File | null) {
    if (!picked) return;
    setUploadingCert(true);
    setCertError("");
    setCertStatus("");
    try {
      const compression = await compressFileForUpload(picked, "balanced");
      const fallbackTitle =
        certTitle.trim() ||
        (vaccineName.trim()
          ? `${vaccineName.trim()} Certificate`
          : picked.name.replace(/\.[^/.]+$/, "").replaceAll("_", " ").replaceAll("-", " ").trim());

      const form = new FormData();
      form.append("title", fallbackTitle || picked.name);
      form.append("document_type", "vaccination_certificate");
      if (administeredOn) form.append("source_date", administeredOn);
      form.append("description", provider.trim() ? `Uploaded from Vaccination Tracker · ${provider.trim()}` : "Uploaded from Vaccination Tracker");
      form.append("file", compression.file);

      const uploaded = await documentsApi.upload<{
        id: number;
        title: string;
        document_type: string;
        source_date: string | null;
        size_bytes?: number;
        analysis_handoff?: { compression?: { saved_bytes?: number } };
      }>(form, token);

      const newOption: VaultDocOption = {
        id: uploaded.id,
        title: uploaded.title,
        document_type: uploaded.document_type || "vaccination_certificate",
        source_date: uploaded.source_date ?? null
      };
      setLocalCertDocs((prev) => [newOption, ...prev.filter((d) => d.id !== newOption.id)]);
      setDocumentId(String(newOption.id));
      setShowCertUpload(false);
      setCertTitle("");

      const serverSaved = uploaded.analysis_handoff?.compression?.saved_bytes ?? 0;
      const totalSaved = compression.savedBytes + serverSaved;
      setCertStatus(
        totalSaved > 0 && picked.size > 0
          ? `Uploaded & linked "${newOption.title}" (${Math.round((totalSaved / picked.size) * 100)}% smaller).`
          : `Uploaded & linked "${newOption.title}" (${formatFileSize(uploaded.size_bytes ?? compression.compressedBytes)}).`
      );
      await onRefresh();
    } catch (err) {
      setCertError(extractCareError(err, "Upload failed. Use PDF, PNG, JPG, WEBP, DOC, or DOCX under 20 MB."));
    } finally {
      setUploadingCert(false);
      if (certFileInputRef.current) certFileInputRef.current.value = "";
    }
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

  const mergedDocs = [
    ...localCertDocs,
    ...docs.filter((d) => !localCertDocs.some((ld) => ld.id === d.id))
  ];
  const certDocs = mergedDocs.filter((d) =>
    ["vaccination_certificate", "lab_report", "other"].includes(d.document_type)
  );
  const docTitleById = new Map(mergedDocs.map((d) => [d.id, d.title]));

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
                  {rec.document_id ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDoc({
                          id: rec.document_id!,
                          title: docTitleById.get(rec.document_id!) || `${rec.vaccine_name} Certificate`
                        })
                      }
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                    >
                      <Eye className="h-3 w-3" aria-hidden />
                      View linked certificate
                    </button>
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
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Link certificate from Medical Vault (optional)
              </span>
              <button
                type="button"
                onClick={() => {
                  setCertError("");
                  setShowCertUpload((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-claro-blue ring-1 ring-blue-200 transition hover:bg-blue-50"
              >
                <Upload className="h-3 w-3" aria-hidden />
                {showCertUpload ? "Hide upload" : "Add new certificate"}
              </button>
            </div>

            {certDocs.length ? (
              <select
                className={careInputClass}
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
              >
                <option value="">None</option>
                {certDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-slate-500">
                No certificates in your vault yet — upload one right here.
              </p>
            )}

            {showCertUpload ? (
              <div className="space-y-2.5 rounded-xl border border-blue-200 bg-white p-3">
                <input
                  className={careInputClass}
                  placeholder={
                    vaccineName.trim()
                      ? `Title (defaults to "${vaccineName.trim()} Certificate")`
                      : "Certificate title (optional)"
                  }
                  value={certTitle}
                  onChange={(e) => setCertTitle(e.target.value)}
                />
                <input
                  ref={certFileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                  className="sr-only"
                  onChange={(e) => void handleInlineCertUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploadingCert}
                  onClick={() => certFileInputRef.current?.click()}
                  className="flex min-h-16 w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-center text-xs transition hover:border-claro-blue hover:bg-blue-50/40 disabled:opacity-60"
                >
                  {uploadingCert ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-claro-blue">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      Compressing &amp; uploading...
                    </span>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 text-claro-blue" aria-hidden />
                      <span className="mt-1 font-semibold text-slate-700">
                        Choose PDF, image, DOC, or DOCX
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Saves to Medical Vault &amp; links automatically (auto-compressed)
                      </span>
                    </>
                  )}
                </button>
              </div>
            ) : null}

            {certStatus ? (
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {certStatus}
              </p>
            ) : null}
            {certError ? <p className="text-xs font-medium text-rose-700">{certError}</p> : null}
          </div>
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

      <DocumentPreviewDrawer
        open={Boolean(previewDoc)}
        documentId={previewDoc?.id ?? null}
        title={previewDoc?.title ?? "Certificate"}
        token={token}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}
