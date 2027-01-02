"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { BookOpen, Loader2, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/design-system";
import { adminApi, type AdminEducationItem } from "@/lib/admin-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function AdminEducationPage() {
  const { token } = useSession();
  const [items, setItems] = useState<AdminEducationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminEducationItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [contentType, setContentType] = useState<AdminEducationItem["content_type"]>("article");
  const [audience, setAudience] = useState("general");
  const [summary, setSummary] = useState("");
  const [reviewStatus, setReviewStatus] = useState("planned_review");
  const [readingMins, setReadingMins] = useState(3);
  const [tagsRaw, setTagsRaw] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setItems(await adminApi.listEducation(token));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  function openNew() {
    setEditing(null);
    setTitle("");
    setContentType("article");
    setAudience("general");
    setSummary("");
    setReviewStatus("planned_review");
    setReadingMins(3);
    setTagsRaw("");
    setModalOpen(true);
  }

  function openEdit(item: AdminEducationItem) {
    setEditing(item);
    setTitle(item.title);
    setContentType(item.content_type);
    setAudience(item.audience);
    setSummary(item.summary);
    setReviewStatus(item.medical_review_status);
    setReadingMins(item.reading_minutes);
    setTagsRaw(item.tags.join(", "));
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!token || !title.trim() || !summary.trim()) return;
    setSaving(true);
    const payload = {
      title: title.trim(),
      content_type: contentType,
      audience: audience.trim() || "general",
      summary: summary.trim(),
      medical_review_status: reviewStatus,
      reading_minutes: readingMins,
      tags: tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    };
    try {
      if (editing) await adminApi.updateEducation(editing.id, payload, token);
      else await adminApi.createEducation(payload, token);
      setModalOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Content Management</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">Education CMS</h1>
          <p className="mt-1 text-sm text-slate-600">
            Create, edit, and review educational articles surfaced inside Care Center.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" aria-hidden />
          New article
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading library...
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-claro-blue">
                    <BookOpen className="h-3 w-3" aria-hidden />
                    {item.content_type}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      item.medical_review_status === "reviewed"
                        ? "bg-emerald-50 text-emerald-700"
                        : item.medical_review_status === "in_review"
                          ? "bg-amber-50 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                    )}
                  >
                    {item.medical_review_status.replaceAll("_", " ")}
                  </span>
                  <span className="text-[11px] text-slate-400">{item.reading_minutes} min</span>
                </div>
                <h2 className="mt-2.5 text-sm font-semibold text-claro-ink">{item.title}</h2>
                <p className="mt-1 text-xs leading-5 text-slate-600">{item.summary}</p>
              </div>
              <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(item)}
                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => token && void adminApi.deleteEducation(item.id, token).then(load)}
                  aria-label="Delete article"
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-claro-rose"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal title={editing ? "Edit education article" : "New education article"} open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Title
            <input required value={title} onChange={(e) => setTitle(e.target.value)} className={cn(inputClass, "mt-1.5")} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-slate-600">
              Type
              <select value={contentType} onChange={(e) => setContentType(e.target.value as AdminEducationItem["content_type"])} className={cn(inputClass, "mt-1.5")}>
                <option value="article">Article</option>
                <option value="biomarker">Biomarker</option>
                <option value="condition">Condition</option>
                <option value="food">Food</option>
                <option value="exercise">Exercise</option>
                <option value="video">Video</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Review status
              <select value={reviewStatus} onChange={(e) => setReviewStatus(e.target.value)} className={cn(inputClass, "mt-1.5")}>
                <option value="planned_review">Planned review</option>
                <option value="in_review">In review</option>
                <option value="reviewed">Reviewed</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-600">
              Read (min)
              <input type="number" min={1} max={60} value={readingMins} onChange={(e) => setReadingMins(Number(e.target.value))} className={cn(inputClass, "mt-1.5")} />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600">
            Summary
            <textarea required rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} className={cn(inputClass, "mt-1.5")} />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Tags (comma-separated)
            <input value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} placeholder="blood sugar, preventive" className={cn(inputClass, "mt-1.5")} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-10 rounded-xl bg-slate-950 px-5 text-sm font-semibold text-white">
              {saving ? "Saving..." : "Save article"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
