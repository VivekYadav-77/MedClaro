"use client";

import { FormEvent, useState } from "react";
import { AlertTriangle, Loader2, Sparkles, Stethoscope, Trash2 } from "lucide-react";
import { CopyQuestionsButton, ReadAloudButton } from "@/components/analysis-helpers";
import {
  CareCard,
  CareEmpty,
  CareField,
  type VaultDocOption,
  careInputClass,
  extractCareError,
  formatShortDate
} from "@/components/care/care-primitives";
import { futureApi, type SecondOpinionRequest } from "@/lib/future-api";
import { cn } from "@/lib/ui";

export function SecondOpinionTab({
  token,
  records,
  docs,
  onRefresh,
  onBanner
}: {
  token: string;
  records: SecondOpinionRequest[];
  docs: VaultDocOption[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [concern, setConcern] = useState("");
  const [selectedDocs, setSelectedDocs] = useState<number[]>([]);
  const [generating, setGenerating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!concern.trim()) return;
    setGenerating(true);
    try {
      await futureApi.createSecondOpinion(
        {
          concern: concern.trim(),
          related_document_ids: selectedDocs
        },
        token
      );
      setConcern("");
      setSelectedDocs([]);
      await onRefresh();
      onBanner({ tone: "success", text: "Second-opinion preparation packet ready." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not generate packet.") });
    } finally {
      setGenerating(false);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      await futureApi.deleteSecondOpinion(id, token);
      await onRefresh();
      onBanner({ tone: "success", text: "Second-opinion packet deleted." });
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not delete packet.") });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-claro-ink">Second Opinion AI</h2>
        <p className="text-xs text-slate-500">
          Organize findings, questions, and tests worth asking before visiting another specialist. Educational prep only — never a diagnosis.
        </p>
      </div>

      <CareCard>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <CareField
            label="What would you like a second specialist to review?"
            hint="Uses your saved reports, medicines, and consented profile as context."
          >
            <textarea
              required
              className={careInputClass}
              rows={3}
              placeholder="e.g. My LDL and HbA1c rose slightly over 6 months — I want clear questions before asking another physician to review my plan."
              value={concern}
              onChange={(e) => setConcern(e.target.value)}
            />
          </CareField>

          {docs.length ? (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">Focus on specific documents (optional)</p>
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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              Urgent symptoms? Call emergency services instead of waiting for a review.
            </p>
            <button
              type="submit"
              disabled={generating || !concern.trim()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? "Preparing packet..." : "Build packet"}
            </button>
          </div>
        </form>
      </CareCard>

      {records.length ? (
        <div className="space-y-4">
          {records.map((rec) => {
            const hasUrgent = rec.safety_language.some((line) => line.startsWith("URGENT:"));
            const speakText = [
              rec.summary_title || "Second opinion packet",
              ...rec.discussion_points,
              ...rec.questions_to_ask
            ].join(". ");
            return (
              <CareCard key={rec.id} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600">
                      <Stethoscope className="h-5 w-5" aria-hidden />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-claro-ink">
                          {rec.summary_title || "Second-opinion packet"}
                        </h3>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          {rec.ai_generated ? "AI reviewed" : "Structured template"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatShortDate(rec.created_at)} · {rec.concern}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ReadAloudButton text={speakText} />
                    <CopyQuestionsButton questions={rec.questions_to_ask} label="Copy Questions" />
                    <button
                      type="button"
                      disabled={busyId === rec.id}
                      onClick={() => void handleDelete(rec.id)}
                      aria-label="Delete second opinion packet"
                      className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>

                {hasUrgent ? (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                    <span>{rec.safety_language[0]}</span>
                  </div>
                ) : null}

                <div className="grid gap-3 md:grid-cols-2">
                  <PacketBox title="Discussion points" items={rec.discussion_points} />
                  <PacketBox title="Questions to ask" items={rec.questions_to_ask} />
                  <PacketBox title="Relevant findings" items={rec.relevant_findings} />
                  <PacketBox title="Tests to discuss" items={rec.missing_tests_to_discuss} />
                </div>
              </CareCard>
            );
          })}
        </div>
      ) : (
        <CareEmpty text="No second-opinion packets yet. Describe a concern above to build a calm, structured brief for another doctor." />
      )}
    </div>
  );
}

function PacketBox({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/75 p-3.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-700">
        {items.map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
