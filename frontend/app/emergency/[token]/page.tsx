"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  Clock,
  Droplets,
  HeartPulse,
  Phone,
  Pill,
  ShieldAlert,
  ShieldCheck,
  UserRound
} from "lucide-react";
import { API_URL } from "@/lib/api";

type EmergencyPayload = {
  label?: string;
  patient_name?: string;
  age?: number | null;
  gender?: string;
  blood_group?: string;
  allergies?: Array<{ name: string; reaction?: string; severity?: string }>;
  current_medicines?: Array<{ brand_name: string; active_ingredient?: string; strength?: string }>;
  known_diseases?: Array<{ name: string; status?: string }>;
  emergency_contacts?: Array<{
    name: string;
    relation?: string;
    phone?: string;
    email?: string;
    is_primary?: boolean;
  }>;
  insurance?: Array<{
    provider_name: string;
    policy_number: string;
    coverage_type?: string;
    emergency_claim_phone?: string;
    valid_until?: string | null;
  }>;
  doctor_contacts?: Array<{
    doctor_name: string;
    specialty?: string;
    clinic?: string;
    phone?: string;
  }>;
  safety_notes?: string[];
  expires_at?: string;
  last_accessed_at?: string;
};

type ViewState =
  | { status: "loading" }
  | { status: "ready"; data: EmergencyPayload }
  | { status: "expired" }
  | { status: "not_found" }
  | { status: "error"; message: string };

function formatExpiry(iso?: string) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export default function PublicEmergencyCardPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";
  const [state, setState] = useState<ViewState>({ status: "loading" });

  useEffect(() => {
    if (!token) {
      setState({ status: "not_found" });
      return;
    }

    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(
          `${API_URL}/family-care/emergency-shares/${encodeURIComponent(token)}/public/`,
          { headers: { Accept: "application/json" }, cache: "no-store" }
        );
        if (cancelled) return;
        if (res.status === 410) {
          setState({ status: "expired" });
          return;
        }
        if (res.status === 404) {
          setState({ status: "not_found" });
          return;
        }
        if (!res.ok) {
          setState({ status: "error", message: `Could not load emergency card (${res.status}).` });
          return;
        }
        const data = (await res.json()) as EmergencyPayload;
        setState({ status: "ready", data });
      } catch {
        if (!cancelled) {
          setState({
            status: "error",
            message: "Unable to reach MedClaro right now. Check your connection and retry."
          });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state.status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <HeartPulse className="mx-auto h-10 w-10 animate-pulse text-rose-600" aria-hidden />
          <h1 className="mt-4 text-lg font-semibold text-slate-900">Loading emergency health card...</h1>
          <p className="mt-1.5 text-sm text-slate-500">Fetching the latest critical information.</p>
        </div>
      </main>
    );
  }

  if (state.status === "expired") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-amber-50/40 px-4">
        <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <Clock className="mx-auto h-10 w-10 text-amber-600" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold text-slate-900">This emergency link has expired</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            For privacy, MedClaro emergency links automatically expire. Ask the patient or a family member to generate a fresh emergency card.
          </p>
        </div>
      </main>
    );
  }

  if (state.status === "not_found" || state.status === "error") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold text-slate-900">
            {state.status === "not_found" ? "Emergency card unavailable" : "Unable to load card"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {state.status === "not_found"
              ? "This emergency link may have been revoked by its owner or the QR code is no longer valid."
              : state.message}
          </p>
        </div>
      </main>
    );
  }

  const data = state.data;
  const allergies = data.allergies ?? [];
  const medicines = data.current_medicines ?? [];
  const conditions = data.known_diseases ?? [];
  const contacts = [...(data.emergency_contacts ?? [])].sort(
    (a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary))
  );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-xl space-y-4">
        {/* Top emergency banner */}
        <header className="overflow-hidden rounded-3xl bg-rose-600 text-white shadow-sm">
          <div className="px-6 py-5">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                Emergency Medical Card
              </span>
              <span className="text-xs font-medium text-rose-100">MedClaro</span>
            </div>

            <div className="mt-4 flex items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold leading-tight">
                  {data.patient_name || data.label || "Patient Emergency Profile"}
                </h1>
                {(data.age || data.gender) ? (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-rose-100">
                    <UserRound className="h-4 w-4" aria-hidden />
                    {[data.age ? `${data.age} yrs` : null, data.gender ? data.gender.replaceAll("_", " ") : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
              </div>

              <div className="shrink-0 rounded-2xl bg-white px-4 py-2.5 text-center text-rose-700 shadow-sm">
                <p className="flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-500">
                  <Droplets className="h-3 w-3" aria-hidden />
                  Blood
                </p>
                <p className="text-2xl font-extrabold leading-tight">
                  {data.blood_group || "—"}
                </p>
              </div>
            </div>
          </div>
          {data.expires_at ? (
            <div className="flex items-center justify-between gap-2 bg-rose-700/60 px-6 py-2 text-xs text-rose-100">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" aria-hidden />
                Link active until {formatExpiry(data.expires_at)}
              </span>
              <span>Read-only</span>
            </div>
          ) : null}
        </header>

        {/* Critical Allergies */}
        <section className="rounded-3xl border-2 border-red-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-5 w-5" aria-hidden />
            <h2 className="text-base font-bold uppercase tracking-wide">Critical Allergies</h2>
          </div>
          {allergies.length ? (
            <div className="mt-3 space-y-2">
              {allergies.map((allergy, idx) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-red-50 px-4 py-3"
                  key={`${allergy.name}-${idx}`}
                >
                  <div>
                    <p className="text-base font-bold text-red-900">{allergy.name}</p>
                    {allergy.reaction ? (
                      <p className="text-sm text-red-700">Reaction: {allergy.reaction}</p>
                    ) : null}
                  </div>
                  {allergy.severity ? (
                    <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold uppercase text-white">
                      {allergy.severity}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No allergies recorded on this profile.</p>
          )}
        </section>

        {/* Emergency Contacts (1-tap call) */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-slate-900">
            <Phone className="h-5 w-5 text-emerald-600" aria-hidden />
            <h2 className="text-base font-semibold">Emergency Contacts</h2>
          </div>
          {contacts.length ? (
            <div className="mt-3 space-y-2.5">
              {contacts.map((contact, idx) => (
                <div
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3"
                  key={`${contact.name}-${idx}`}
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {contact.name}
                      {contact.is_primary ? (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Primary
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-500">
                      {[contact.relation, contact.phone].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {contact.phone ? (
                    <a
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
                      href={`tel:${contact.phone}`}
                    >
                      <Phone className="h-4 w-4" aria-hidden />
                      Call
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No emergency contacts listed.</p>
          )}
        </section>

        {/* Active Medications */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-slate-900">
            <Pill className="h-5 w-5 text-claro-blue" aria-hidden />
            <h2 className="text-base font-semibold">Active Medications</h2>
          </div>
          {medicines.length ? (
            <ul className="mt-3 divide-y divide-slate-100">
              {medicines.map((med, idx) => (
                <li className="py-2.5 first:pt-0 last:pb-0" key={`${med.brand_name}-${idx}`}>
                  <p className="font-semibold text-slate-900">
                    {med.brand_name}
                    {med.strength ? (
                      <span className="ml-1.5 text-sm font-normal text-slate-500">{med.strength}</span>
                    ) : null}
                  </p>
                  {med.active_ingredient ? (
                    <p className="text-xs text-slate-500">{med.active_ingredient}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No active medications currently recorded.</p>
          )}
        </section>

        {/* Known Conditions */}
        <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-slate-900">
            <HeartPulse className="h-5 w-5 text-claro-mint" aria-hidden />
            <h2 className="text-base font-semibold">Known Conditions</h2>
          </div>
          {conditions.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {conditions.map((cond, idx) => (
                <span
                  className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm font-medium text-slate-800"
                  key={`${cond.name}-${idx}`}
                >
                  {cond.name}
                  {cond.status ? (
                    <span className="ml-1.5 text-xs text-slate-500">({cond.status})</span>
                  ) : null}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">No known conditions recorded.</p>
          )}
        </section>

        {/* Opted-in Insurance & Doctor Contacts */}
        {(data.insurance?.length ?? 0) > 0 ? (
          <section className="rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-slate-900">
              <ShieldCheck className="h-5 w-5 text-emerald-600" aria-hidden />
              <h2 className="text-base font-semibold">Health Insurance</h2>
            </div>
            <div className="mt-3 space-y-2.5">
              {data.insurance!.map((policy, idx) => (
                <div key={`${policy.policy_number}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-100 bg-emerald-50/50 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{policy.provider_name}</p>
                    <p className="text-xs text-slate-600">
                      Policy: {policy.policy_number}
                      {policy.coverage_type ? ` · ${policy.coverage_type}` : ""}
                    </p>
                  </div>
                  {policy.emergency_claim_phone ? (
                    <a
                      href={`tel:${policy.emergency_claim_phone}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden />
                      Claim line
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {(data.doctor_contacts?.length ?? 0) > 0 ? (
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 text-slate-900">
              <HeartPulse className="h-5 w-5 text-claro-blue" aria-hidden />
              <h2 className="text-base font-semibold">Primary Doctor Contacts</h2>
            </div>
            <div className="mt-3 space-y-2">
              {data.doctor_contacts!.map((doc, idx) => (
                <div key={`${doc.doctor_name}-${idx}`} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{doc.doctor_name}</p>
                    <p className="text-xs text-slate-500">
                      {[doc.specialty, doc.clinic].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {doc.phone ? (
                    <a
                      href={`tel:${doc.phone}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-3 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden />
                      Call
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs leading-5 text-slate-500">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
          <p>
            This temporary, read-only card shows only critical information shared by the patient via MedClaro. It does not replace clinical assessment.
          </p>
        </footer>
      </div>
    </main>
  );
}
