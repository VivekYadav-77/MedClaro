"use client";

import { FormEvent, useState } from "react";
import { CalendarClock, Check, Loader2, Phone, Plus, QrCode, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import {
  CareCard,
  CareEmpty,
  CareField,
  type VaultDocOption,
  careInputClass,
  extractCareError
} from "@/components/care/care-primitives";
import { futureApi, type Appointment } from "@/lib/future-api";
import { cn } from "@/lib/ui";

export function AppointmentsTab({
  token,
  records,
  docs,
  onRefresh,
  onBanner
}: {
  token: string;
  records: Appointment[];
  docs: VaultDocOption[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [title, setTitle] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [clinic, setClinic] = useState("");
  const [doctorPhone, setDoctorPhone] = useState("");
  const [appointmentAt, setAppointmentAt] = useState("");
  const [visitReason, setVisitReason] = useState("");
  const [questionsRaw, setQuestionsRaw] = useState("");
  const [selectedDocs, setSelectedDocs] = useState<number[]>([]);
  const [shareInEmergency, setShareInEmergency] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !appointmentAt) return;
    setSaving(true);
    try {
      const preparedQuestions = questionsRaw
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      await futureApi.createAppointment(
        {
          title: title.trim(),
          doctor_name: doctorName.trim(),
          specialty: specialty.trim(),
          clinic: clinic.trim(),
          doctor_phone: doctorPhone.trim(),
          appointment_at: new Date(appointmentAt).toISOString(),
          visit_reason: visitReason.trim(),
          prepared_questions: preparedQuestions,
          document_ids: selectedDocs,
          share_in_emergency: shareInEmergency
        },
        token
      );
      setModalOpen(false);
      setTitle("");
      setDoctorName("");
      setSpecialty("");
      setClinic("");
      setDoctorPhone("");
      setAppointmentAt("");
      setVisitReason("");
      setQuestionsRaw("");
      setSelectedDocs([]);
      setShareInEmergency(false);
      await onRefresh();
      onBanner({ tone: "success", text: "Appointment saved and added to your Timeline." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not save appointment.") });
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(rec: Appointment, nextStatus: Appointment["status"]) {
    setBusyId(rec.id);
    try {
      await futureApi.updateAppointment(rec.id, { status: nextStatus }, token);
      await onRefresh();
      onBanner({ tone: "success", text: `Marked appointment as ${nextStatus}.` });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update appointment.") });
    } finally {
      setBusyId(null);
    }
  }

  async function toggleEmergency(rec: Appointment) {
    setBusyId(rec.id);
    try {
      await futureApi.updateAppointment(rec.id, { share_in_emergency: !rec.share_in_emergency }, token);
      await onRefresh();
      onBanner({
        tone: "success",
        text: !rec.share_in_emergency
          ? "Doctor contact opted into Emergency QR."
          : "Doctor contact removed from Emergency QR."
      });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update Emergency QR setting.") });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await futureApi.deleteAppointment(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Appointment deleted." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not delete appointment.") });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-claro-ink">Appointments</h2>
          <p className="text-xs text-slate-500">
            Organize upcoming visits, prepared questions, documents, and optional Emergency QR doctor contacts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add appointment
        </button>
      </div>

      {records.length ? (
        <div className="space-y-3">
          {records.map((rec) => {
            const dt = new Date(rec.appointment_at);
            const label = Number.isNaN(dt.getTime())
              ? rec.appointment_at
              : dt.toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit"
                });
            return (
              <CareCard key={rec.id} className="space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-claro-blue">
                      <CalendarClock className="h-4 w-4" aria-hidden />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-claro-ink">{rec.title}</h3>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                            rec.status === "upcoming"
                              ? "bg-blue-50 text-claro-blue"
                              : rec.status === "completed"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                          )}
                        >
                          {rec.status}
                        </span>
                        {rec.share_in_emergency ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            <QrCode className="h-3 w-3" aria-hidden />
                            On Emergency QR
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {label}
                        {rec.doctor_name ? ` · ${rec.doctor_name}` : ""}
                        {rec.specialty ? ` (${rec.specialty})` : ""}
                        {rec.clinic ? ` · ${rec.clinic}` : ""}
                      </p>
                      {rec.doctor_phone ? (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500">
                          <Phone className="h-3 w-3" aria-hidden />
                          {rec.doctor_phone}
                        </p>
                      ) : null}
                      {rec.visit_reason ? (
                        <p className="mt-1.5 text-xs text-slate-600">{rec.visit_reason}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === rec.id}
                      onClick={() => void toggleEmergency(rec)}
                      className={cn(
                        "min-h-8 rounded-xl border px-2.5 text-[11px] font-semibold transition",
                        rec.share_in_emergency
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      {rec.share_in_emergency ? "Hide from QR" : "Share on QR"}
                    </button>
                    {rec.status === "upcoming" ? (
                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => void toggleStatus(rec, "completed")}
                        className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700"
                      >
                        <Check className="h-3 w-3" />
                        Done
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busyId === rec.id}
                      onClick={() => void handleDelete(rec.id)}
                      aria-label={`Delete ${rec.title}`}
                      className="grid h-8 w-8 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>

                {rec.prepared_questions.length ? (
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Prepared questions
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {rec.prepared_questions.map((q, idx) => (
                        <li key={idx}>{q}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CareCard>
            );
          })}
        </div>
      ) : (
        <CareEmpty
          text="No appointments scheduled yet. Log your next checkup or specialist visit to keep questions and reports ready."
          action={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add appointment
            </button>
          }
        />
      )}

      <Modal title="Schedule appointment" size="lg" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSubmit(e)} className="max-h-[72vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <CareField label="Visit title">
              <input
                required
                className={careInputClass}
                placeholder="e.g. Annual Bloodwork Review"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </CareField>
            <CareField label="Date & time">
              <input
                required
                type="datetime-local"
                className={careInputClass}
                value={appointmentAt}
                onChange={(e) => setAppointmentAt(e.target.value)}
              />
            </CareField>
            <CareField label="Doctor name (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. Dr. Meera Rao"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
              />
            </CareField>
            <CareField label="Specialty (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. Internal Medicine"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
              />
            </CareField>
            <CareField label="Clinic / hospital (optional)">
              <input
                className={careInputClass}
                placeholder="e.g. Apollo Clinic"
                value={clinic}
                onChange={(e) => setClinic(e.target.value)}
              />
            </CareField>
            <CareField label="Doctor phone (optional)">
              <input
                className={careInputClass}
                placeholder="+91 98201 00000"
                value={doctorPhone}
                onChange={(e) => setDoctorPhone(e.target.value)}
              />
            </CareField>
          </div>
          <CareField label="Reason for visit (optional)">
            <input
              className={careInputClass}
              placeholder="e.g. Follow up on LDL and thyroid labs"
              value={visitReason}
              onChange={(e) => setVisitReason(e.target.value)}
            />
          </CareField>
          <CareField label="Prepared questions (one per line)">
            <textarea
              className={careInputClass}
              rows={3}
              placeholder={"Should I repeat HbA1c in 3 months?\nAre any supplements conflicting?"}
              value={questionsRaw}
              onChange={(e) => setQuestionsRaw(e.target.value)}
            />
          </CareField>
          {docs.length ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">Attach documents from Vault</p>
              <div className="flex flex-wrap gap-1.5">
                {docs.slice(0, 12).map((d) => {
                  const active = selectedDocs.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setSelectedDocs((prev) =>
                          prev.includes(d.id) ? prev.filter((id) => id !== d.id) : [...prev, d.id]
                        )
                      }
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs font-medium",
                        active ? "border-claro-blue bg-blue-50 text-claro-blue" : "border-slate-200 text-slate-600"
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
              <strong>Show doctor contact on Emergency QR card</strong> — exposes only doctor name, specialty, clinic, and phone.
            </span>
          </label>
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
              Save appointment
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
