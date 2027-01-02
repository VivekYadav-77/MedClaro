"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, EyeOff, Loader2, Pill, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import {
  adminApi,
  type AdminFutureScope,
  type AdminPartnerBoundary,
  type AdminPartnerConnection
} from "@/lib/admin-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function AdminFutureScopePage() {
  const { token } = useSession();
  const [data, setData] = useState<AdminFutureScope | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [partnerType, setPartnerType] = useState<AdminPartnerConnection["partner_type"]>("hospital");
  const [providerName, setProviderName] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [editingBoundary, setEditingBoundary] = useState<AdminPartnerBoundary | null>(null);
  const [boundaryStatus, setBoundaryStatus] = useState("");
  const [boundaryText, setBoundaryText] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setData(await adminApi.futureScope(token));
    } catch {
      setBanner({ tone: "error", text: "Could not load future-scope planning data." });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreatePartner(e: FormEvent) {
    e.preventDefault();
    if (!token || !providerName.trim()) return;
    setSaving(true);
    const boundary = data?.boundaries.find((b) => b.partner_type === partnerType);
    try {
      await adminApi.createPartner(
        {
          partner_type: partnerType,
          provider_name: providerName.trim(),
          consent_scopes: boundary?.outbound_data ?? [],
          notes: notes.trim()
        },
        token
      );
      setPartnerModalOpen(false);
      setProviderName("");
      setNotes("");
      await load();
      setBanner({ tone: "success", text: "Added future-scope partner planning record." });
    } catch {
      setBanner({ tone: "error", text: "Could not create partner planning record." });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBoundary(e: FormEvent) {
    e.preventDefault();
    if (!token || !editingBoundary) return;
    setSaving(true);
    try {
      await adminApi.updateBoundary(
        editingBoundary.id,
        { status: boundaryStatus, permission_boundary: boundaryText },
        token
      );
      setEditingBoundary(null);
      await load();
      setBanner({ tone: "success", text: "Updated partner integration boundary." });
    } catch {
      setBanner({ tone: "error", text: "Could not update boundary." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading future-scope modules...
      </div>
    );
  }

  const hospitalBoundary = data?.boundaries.find((b) => b.partner_type === "hospital");
  const pharmacyBoundary = data?.boundaries.find((b) => b.partner_type === "pharmacy");
  const otherBoundaries = (data?.boundaries ?? []).filter(
    (b) => b.partner_type !== "hospital" && b.partner_type !== "pharmacy"
  );
  const futureScopeModules = (data?.roadmap ?? []).filter((m) => !m.exposed_to_users);
  const liveModules = (data?.roadmap ?? []).filter((m) => m.exposed_to_users);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-900">
            <EyeOff className="h-3.5 w-3.5" aria-hidden />
            Admin Only · Hidden from Common Users
          </span>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-claro-ink">
            Future Scope: Hospitals &amp; Pharmacy
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            {data?.future_scope_notice}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPartnerModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add Partner Record
        </button>
      </div>

      {banner ? (
        <div
          className={cn(
            "rounded-2xl border px-4 py-3 text-sm",
            banner.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Primary Future-Scope Sections: Hospitals & Pharmacy */}
      <div className="grid gap-5 md:grid-cols-2">
        {hospitalBoundary ? (
          <BoundaryCard
            icon={Building2}
            iconTone="bg-indigo-50 text-indigo-700"
            title="Hospitals (Future Scope)"
            boundary={hospitalBoundary}
            onEdit={() => {
              setEditingBoundary(hospitalBoundary);
              setBoundaryStatus(hospitalBoundary.status);
              setBoundaryText(hospitalBoundary.permission_boundary);
            }}
          />
        ) : null}
        {pharmacyBoundary ? (
          <BoundaryCard
            icon={Pill}
            iconTone="bg-teal-50 text-teal-700"
            title="Pharmacy (Future Scope)"
            boundary={pharmacyBoundary}
            onEdit={() => {
              setEditingBoundary(pharmacyBoundary);
              setBoundaryStatus(pharmacyBoundary.status);
              setBoundaryText(pharmacyBoundary.permission_boundary);
            }}
          />
        ) : null}
      </div>

      {/* Other Partner Boundaries */}
      {otherBoundaries.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {otherBoundaries.map((b) => (
            <BoundaryCard
              key={b.id}
              icon={ShieldCheck}
              iconTone="bg-slate-100 text-slate-700"
              title={`${b.partner_type.charAt(0).toUpperCase()}${b.partner_type.slice(1)} External API`}
              boundary={b}
              onEdit={() => {
                setEditingBoundary(b);
                setBoundaryStatus(b.status);
                setBoundaryText(b.permission_boundary);
              }}
            />
          ))}
        </div>
      ) : null}

      {/* Admin-Only Partner Planning Records (Preserves legacy DB rows safely!) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-claro-ink">Partner Planning Records</h2>
            <p className="text-xs text-slate-500">
              Admin-only ledger of hospital, pharmacy, and external integration pilots. Existing records are preserved safely here.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
            {data?.partner_connections.length ?? 0} total
          </span>
        </div>

        {data?.partner_connections.length ? (
          <div className="mt-4 divide-y divide-slate-100">
            {data.partner_connections.map((conn) => (
              <div key={conn.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-claro-ink">{conn.provider_name}</span>
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold capitalize text-indigo-700">
                      {conn.partner_type}
                    </span>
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
                    <span className="text-slate-400">Owner: @{conn.owner_username}</span>
                  </div>
                  {conn.notes ? <p className="mt-1 text-slate-500">{conn.notes}</p> : null}
                </div>
                <div className="flex items-center gap-1.5">
                  {conn.status !== "paused" && conn.status !== "revoked" ? (
                    <button
                      type="button"
                      onClick={() =>
                        token &&
                        void adminApi.updatePartner(conn.id, { status: "paused" }, token).then(load)
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        token &&
                        void adminApi.updatePartner(conn.id, { status: "active" }, token).then(load)
                      }
                      className="rounded-lg border border-emerald-200 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      Activate
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      token &&
                      void adminApi.deletePartner(conn.id, token).then(load)
                    }
                    aria-label="Delete partner record"
                    className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
            No hospital or pharmacy planning records added yet.
          </p>
        )}
      </section>

      {/* Complete Roadmap Matrix */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-claro-ink">Full Ecosystem Visibility Matrix</h2>
        <div className="mt-4 space-y-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-amber-700">
              Admin-Only Future Scope ({futureScopeModules.length})
            </p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {futureScopeModules.map((mod) => (
                <div key={mod.module_key} className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold capitalize text-amber-950">
                      {mod.module_key.replaceAll("_", " ")}
                    </span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-900">
                      Hidden from users
                    </span>
                  </div>
                  <p className="mt-1 text-amber-900/80">{mod.user_value}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
              Live on Common Platform ({liveModules.length})
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {liveModules.map((mod) => (
                <div key={mod.module_key} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-medium capitalize text-slate-800">
                    {mod.module_key.replaceAll("_", " ")}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" aria-hidden />
                    {mod.status.replaceAll("_", " ")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Add Partner Modal */}
      <Modal title="Add future-scope partner record" open={partnerModalOpen} onClose={() => setPartnerModalOpen(false)}>
        <form onSubmit={(e) => void handleCreatePartner(e)} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Partner type
            <select
              value={partnerType}
              onChange={(e) => setPartnerType(e.target.value as AdminPartnerConnection["partner_type"])}
              className={cn(inputClass, "mt-1.5")}
            >
              <option value="hospital">Hospital (Future Scope)</option>
              <option value="pharmacy">Pharmacy (Future Scope)</option>
              <option value="appointment">Appointment API</option>
              <option value="insurance">Insurance API</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Provider name
            <input
              required
              placeholder="e.g. City General Hospital"
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              className={cn(inputClass, "mt-1.5")}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Planning notes
            <textarea
              rows={3}
              placeholder="API requirements, compliance checks, or pilot details"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={cn(inputClass, "mt-1.5")}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPartnerModalOpen(false)} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-10 rounded-xl bg-slate-950 px-5 text-sm font-semibold text-white">
              {saving ? "Saving..." : "Save record"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Boundary Modal */}
      <Modal
        title={`Edit ${editingBoundary?.partner_type ?? ""} boundary`}
        open={Boolean(editingBoundary)}
        onClose={() => setEditingBoundary(null)}
      >
        <form onSubmit={(e) => void handleSaveBoundary(e)} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Status
            <select value={boundaryStatus} onChange={(e) => setBoundaryStatus(e.target.value)} className={cn(inputClass, "mt-1.5")}>
              <option value="planned_partner_dependency">Planned partner dependency</option>
              <option value="sandbox_review">Sandbox / compliance review</option>
              <option value="future_scope">Future scope</option>
              <option value="ready_for_rollout">Ready for rollout</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Permission boundary policy
            <textarea
              rows={3}
              value={boundaryText}
              onChange={(e) => setBoundaryText(e.target.value)}
              className={cn(inputClass, "mt-1.5")}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditingBoundary(null)} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-10 rounded-xl bg-slate-950 px-5 text-sm font-semibold text-white">
              {saving ? "Saving..." : "Update"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function BoundaryCard({
  icon: Icon,
  iconTone,
  title,
  boundary,
  onEdit
}: {
  icon: typeof Building2;
  iconTone: string;
  title: string;
  boundary: AdminPartnerBoundary;
  onEdit: () => void;
}) {
  return (
    <section className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", iconTone)}>
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-semibold text-claro-ink">{title}</h2>
              <p className="text-[11px] font-medium uppercase text-slate-500">
                {boundary.status.replaceAll("_", " ")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onEdit}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Edit
          </button>
        </div>

        <p className="mt-3 text-sm leading-6 text-slate-600">{boundary.permission_boundary}</p>

        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="font-semibold text-slate-700">Planned inbound</p>
            <p className="mt-1 text-slate-500">{boundary.inbound_data.join(", ") || "—"}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="font-semibold text-slate-700">Allowed outbound</p>
            <p className="mt-1 text-slate-500">{boundary.outbound_data.join(", ") || "—"}</p>
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
        <span>Consent required: {boundary.consent_required ? "Yes" : "No"}</span>
        <span className="font-semibold text-amber-700">Not visible to users</span>
      </div>
    </section>
  );
}
