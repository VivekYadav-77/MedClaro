"use client";

import { useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Loader2,
  Printer,
  Sparkles,
  Stethoscope,
  Syringe,
  Watch
} from "lucide-react";
import {
  CopyQuestionsButton,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { ToastNotice } from "@/components/toast-provider";

export type FamilyDoctorSummary = {
  id: number;
  title: string;
  generated_at: string;
  questions_for_doctor: string[];
  summary_payload: {
    patient_identity?: { blood_group?: string };
    allergies?: Array<{ name: string; severity?: string }>;
    active_medicines?: Array<{ brand_name: string; strength?: string }>;
    mismatch_flags?: string[];
    upcoming_appointments?: Array<{
      id: number;
      title: string;
      doctor_name?: string;
      clinic?: string;
      appointment_at: string;
    }>;
    vaccination_highlights?: Array<{
      id: number;
      vaccine_name: string;
      dose_label?: string;
      status: string;
      next_due_on?: string | null;
      is_overdue?: boolean;
    }>;
    wearable_7d_averages?: {
      avg_steps?: number | null;
      avg_sleep_hours?: number | null;
      avg_resting_heart_rate?: number | null;
      avg_spo2_percent?: number | null;
    };
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
      daily_progress_note: string;
    };
  };
};

function formatDateTime(iso?: string | null) {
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

export function DoctorSummaryView({
  summaries,
  generating,
  notice,
  onClearNotice,
  onBack,
  onGenerate
}: {
  summaries: FamilyDoctorSummary[];
  generating: boolean;
  notice: string;
  onClearNotice: () => void;
  onBack: () => void;
  onGenerate: () => Promise<void>;
}) {
  const [showPrevious, setShowPrevious] = useState(false);
  const [expandedIds, setExpandedIds] = useState<number[]>([]);

  const activeSummary = summaries[0] ?? null;
  const previousSummaries = summaries.slice(1);

  const speakText = activeSummary
    ? [
        activeSummary.summary_payload.narrative?.executive_brief ?? "",
        ...(activeSummary.summary_payload.narrative?.priority_findings ?? []),
        ...activeSummary.questions_for_doctor
      ]
        .filter(Boolean)
        .join(". ")
    : "";

  const avgs = activeSummary?.summary_payload.wearable_7d_averages;
  const hasWearables =
    avgs &&
    (avgs.avg_steps != null ||
      avgs.avg_sleep_hours != null ||
      avgs.avg_resting_heart_rate != null ||
      avgs.avg_spo2_percent != null);

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Family Care
        </button>
        <div className="flex flex-wrap gap-2">
          {activeSummary ? (
            <>
              <ReadAloudButton text={speakText} />
              <CopyQuestionsButton
                questions={activeSummary.questions_for_doctor}
                label="Copy Questions"
              />
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden />
                Print
              </button>
            </>
          ) : null}
          <button
            type="button"
            disabled={generating}
            onClick={() => void onGenerate()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating ? "Generating..." : activeSummary ? "Refresh" : "Generate"}
          </button>
        </div>
      </div>

      <ToastNotice tone="success" message={notice} onDismiss={onClearNotice} />

      {activeSummary ? (
        <article className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">{activeSummary.title}</h1>
              <p className="text-xs text-slate-500">
                Generated {formatDateTime(activeSummary.generated_at)}
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Latest visit brief
            </span>
          </div>

          {activeSummary.summary_payload.narrative?.executive_brief ? (
            <p className="rounded-2xl bg-blue-50/60 p-4 text-sm leading-6 text-slate-800">
              {activeSummary.summary_payload.narrative.executive_brief}
            </p>
          ) : null}

          {activeSummary.summary_payload.allergies?.length ? (
            <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
              <strong className="uppercase">Allergies:</strong>{" "}
              {activeSummary.summary_payload.allergies
                .map((a) => `${a.name}${a.severity ? ` (${a.severity})` : ""}`)
                .join(", ")}
            </p>
          ) : null}

          {activeSummary.summary_payload.narrative?.priority_findings?.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {activeSummary.summary_payload.narrative.priority_findings.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          ) : null}

          {/* Enriched Care Center Snapshot inside Doctor Summary */}
          {(activeSummary.summary_payload.upcoming_appointments?.length ||
            activeSummary.summary_payload.vaccination_highlights?.length ||
            hasWearables) ? (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              {activeSummary.summary_payload.upcoming_appointments?.length ? (
                <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <CalendarClock className="h-3.5 w-3.5 text-claro-blue" aria-hidden />
                    Upcoming Appointments
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {activeSummary.summary_payload.upcoming_appointments.map((a) => (
                      <li key={a.id} className="text-slate-700">
                        <span className="font-semibold text-slate-900">{a.title}</span> —{" "}
                        {formatLocalDate(a.appointment_at)}
                        {a.doctor_name ? ` (${a.doctor_name})` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {activeSummary.summary_payload.vaccination_highlights?.length ? (
                <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Syringe className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                    Vaccination Highlights
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {activeSummary.summary_payload.vaccination_highlights.slice(0, 4).map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate font-medium text-slate-900">{v.vaccine_name}</span>
                        <span
                          className={
                            v.is_overdue
                              ? "rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                              : "rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-700"
                          }
                        >
                          {v.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {hasWearables ? (
                <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 text-xs sm:col-span-2">
                  <p className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Watch className="h-3.5 w-3.5 text-claro-mint" aria-hidden />
                    7-Day Wearable Averages
                  </p>
                  <div className="mt-2 flex flex-wrap gap-4 text-slate-700">
                    {avgs?.avg_steps != null ? (
                      <span>
                        <strong>{avgs.avg_steps.toLocaleString()}</strong> steps/day
                      </span>
                    ) : null}
                    {avgs?.avg_sleep_hours != null ? (
                      <span>
                        <strong>{avgs.avg_sleep_hours}h</strong> sleep
                      </span>
                    ) : null}
                    {avgs?.avg_resting_heart_rate != null ? (
                      <span>
                        <strong>{avgs.avg_resting_heart_rate} bpm</strong> resting HR
                      </span>
                    ) : null}
                    {avgs?.avg_spo2_percent != null ? (
                      <span>
                        <strong>{avgs.avg_spo2_percent}%</strong> SpO₂
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-2xl bg-emerald-50/50 p-4">
            <p className="text-xs font-semibold uppercase text-emerald-900">
              Questions for your doctor
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-800">
              {activeSummary.questions_for_doctor.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ol>
          </div>
        </article>
      ) : (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center">
          <Stethoscope className="mx-auto h-9 w-9 text-claro-blue" aria-hidden />
          <p className="mt-3 text-sm font-semibold text-slate-900">No summary yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Create a printable one-page brief including reports, medicines, visits, vaccines &amp; wearables.
          </p>
        </div>
      )}

      {previousSummaries.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm print:hidden">
          <button
            type="button"
            onClick={() => setShowPrevious((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50"
          >
            <span className="text-sm font-semibold text-slate-900">
              Previous summaries ({previousSummaries.length})
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
              {showPrevious ? "Hide" : "Show history"}
              {showPrevious ? (
                <ChevronUp className="h-4 w-4" aria-hidden />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden />
              )}
            </span>
          </button>

          {showPrevious ? (
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {previousSummaries.map((item) => {
                const expanded = expandedIds.includes(item.id);
                return (
                  <div key={item.id} className="p-4 sm:px-5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) =>
                          prev.includes(item.id)
                            ? prev.filter((id) => id !== item.id)
                            : [...prev, item.id]
                        )
                      }
                      className="flex w-full items-start justify-between gap-3 text-left"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {formatDateTime(item.generated_at)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-claro-blue">
                        {expanded ? "Collapse" : "View"}
                      </span>
                    </button>
                    {expanded ? (
                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-700">
                        {item.summary_payload.narrative?.executive_brief ? (
                          <p className="leading-5">{item.summary_payload.narrative.executive_brief}</p>
                        ) : null}
                        {item.questions_for_doctor.length ? (
                          <ul className="list-disc space-y-0.5 pl-4">
                            {item.questions_for_doctor.map((q, idx) => (
                              <li key={idx}>{q}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
