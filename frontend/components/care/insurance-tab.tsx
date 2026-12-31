"use client";

import { FormEvent, useState } from "react";
import { Loader2, Phone, Plus, QrCode, ShieldCheck, Trash2 } from "lucide-react";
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
import { futureApi, type InsurancePolicy } from "@/lib/future-api";
import { cn } from "@/lib/ui";

export function InsuranceTab({
  token,
  records,
  docs,
  onRefresh,
  onBanner
}: {
  token: string;
  records: InsurancePolicy[];
  docs: VaultDocOption[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [providerName, setProviderName] = useState("");
  const [policyNumber, setPolicyNumber] = useState("");
  const [coverageType, setCoverageType] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [claimPhone, setClaimPhone] = useState("");
  const [docIds, setDocIds] = useState<number[]>([]);
  const [shareInEmergency, setShareInEmergency] = useState(false);
  const [notes, setNotes] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!providerName.trim() || !policyNumber.trim()) return;
    setSaving(true);
    try {
      await futureApi.createInsurance(
        {
          provider_name: providerName.trim(),
          policy_number: policyNumber.trim(),
          coverage_type: coverageType.trim(),
          valid_from: validFrom || null,
          valid_until: validUntil || null,
          emergency_claim_phone: claimPhone.trim(),
          document_ids: docIds,
          share_in_emergency: shareInEmergency,
          notes: notes.trim()
        },
        token
      );
      setModalOpen(false);
      setProviderName("");
      setPolicyNumber("");
      setCoverageType("");
      setValidFrom("");
      setValidUntil("");
      setClaimPhone("");
      setDocIds([]);
      setShareInEmergency(false);
      setNotes("");
      await onRefresh();
      onBanner({ tone: "success", text: "Insurance policy saved." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save insurance policy.") });
    } finally {
      setSaving(false);
    }
  }

  async function toggleEmergency(policy: InsurancePolicy) {
    setBusyId(policy.id);
    try {
      await futureApi.updateInsurance(policy.id, { share_in_emergency: !policy.share_in_emergency }, token);
      await onRefresh();
      onBanner({
        tone: "success",
        text: !policy.share_in_emergency
          ? `${policy.provider_name} added to Emergency QR (provider, policy number & claim phone only).`
          : `${policy.provider_name} removed from Emergency QR.`
      });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update Emergency QR opt-in.") });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await futureApi.deleteInsurance(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Insurance policy removed." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not remove policy.") });
    } finally {
      setBusyId(null);
    }
  }

  const insuranceDocs = docs.filter((d) =>
    ["insurance", "insurance_document", "bill", "invoice", "other"].includes(d.document_type)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-claro-ink">Insurance Folder</h2>
          <p className="text-xs text-slate-500">
            Keep policy numbers, claim lines, and linked bills organized. Private from Emergency QR unless you opt in.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add policy
        </button>
      </div>

      {records.length ? (
        <div className="space-y-3">
          {records.map((policy) => (
            <CareCard key={policy.id} className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-claro-mint">
                  <ShieldCheck className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-claro-ink">{policy.provider_name}</h3>
                    {policy.coverage_type ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {policy.coverage_type}
                      </span>
                    ) : null}
                    {policy.share_in_emergency ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                        <QrCode className="h-3 w-3" aria-hidden />
                        On Emergency QR
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                        Private
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-700">Policy: {policy.policy_number}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {policy.valid_from || policy.valid_until
                      ? `Valid: ${formatShortDate(policy.valid_from)} – ${formatShortDate(policy.valid_until)}`
                      : "No validity dates saved"}
                    {policy.document_ids.length ? ` · ${policy.document_ids.length} doc(s) linked` : ""}
                  </p>
                  {policy.emergency_claim_phone ? (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-600">
                      <Phone className="h-3 w-3" aria-hidden />
                      Claim helpline: {policy.emergency_claim_phone}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === policy.id}
                  onClick={() => void toggleEmergency(policy)}
                  className={cn(
                    "min-h-9 rounded-xl border px-3 text-xs font-semibold transition",
                    policy.share_in_emergency
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  {policy.share_in_emergency ? "Remove from QR" : "Share on QR"}
                </button>
                <button
                  type="button"
                  disabled={busyId === policy.id}
                  onClick={() => void handleDelete(policy.id)}
                  aria-label={`Delete ${policy.provider_name}`}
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
          text="No insurance policies added yet. Store your health cover and claim helpline here for fast access during hospital visits."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add first policy
            </button>
          }
        />
      )}

      <Modal title="Add insurance policy" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Provider name">
              <input
                required
                className={careInputClass}
                placeholder="e.g. Star Health, HDFC Ergo"
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
              />
            </CareField>
            <CareField label="Policy number">
              <input
                required
                className={careInputClass}
                placeholder="e.g. POL-2026-001"
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
              />
            </CareField>
            <CareField label="Coverage type (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. Family floater"
                value={coverageType}
                onChange={(e) => setCoverageType(e.target.value)}
              />
            </CareField>
            <CareField label="Emergency claim phone (optional)">
              <input
                className={careInputClass}
                placeholder="+91 1800 000 0000"
                value={claimPhone}
                onChange={(e) => setClaimPhone(e.target.value)}
              />
            </CareField>
            <CareField label="Valid from (optional)">
              <input type="date" className={careInputClass} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
            </CareField>
            <CareField label="Valid until (optional)">
              <input type="date" className={careInputClass} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </CareField>
          </div>
          {insuranceDocs.length ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">Link Vault documents</p>
              <div className="flex flex-wrap gap-1.5">
                {insuranceDocs.slice(0, 12).map((d) => {
                  const active = docIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setDocIds((prev) =>
                          prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                        )
                      }
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium",
                        active ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"
                      )}
                    >
                      {active ? "✓ " : ""}
                      {d.title}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={shareInEmergency}
              onChange={(e) => setShareInEmergency(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-claro-blue"
            />
            <span>
              <strong>Show on Emergency QR card</strong> — exposes only provider name, policy number, coverage type, and claim helpline. Never exposes attached PDFs or notes.
            </span>
          </label>
          <CareField label="Notes (optional)">
            <textarea
              className={careInputClass}
              rows={2}
              placeholder="TPA contact, deductible notes, renewal reminder"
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
              Save policy
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
