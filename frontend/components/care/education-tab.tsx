"use client";

import { useMemo, useState } from "react";
import { Bookmark, BookOpen, CheckCircle2, RotateCcw, Search, Sparkles, X } from "lucide-react";
import { CareCard, CareEmpty, careInputClass, extractCareError } from "@/components/care/care-primitives";
import { futureApi, type EducationItem } from "@/lib/future-api";
import { cn } from "@/lib/ui";

const TYPE_FILTERS = [
  { key: "", label: "All" },
  { key: "biomarker", label: "Biomarkers" },
  { key: "condition", label: "Conditions" },
  { key: "food", label: "Nutrition" },
  { key: "exercise", label: "Fitness" },
  { key: "article", label: "Articles" },
  { key: "video", label: "Guides" }
];

export function EducationTab({
  token,
  items,
  onRefresh,
  onBanner
}: {
  token: string;
  items: EducationItem[];
  onRefresh: () => Promise<void>;
  onBanner: (b: { tone: "success" | "error"; text: string }) => void;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [onlyRecommended, setOnlyRecommended] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().replace(/^["'`]+|["'`]+$/g, "").toLowerCase();
    return items.filter((item) => {
      if (typeFilter && item.content_type !== typeFilter) return false;
      if (onlyRecommended && !item.is_recommended) return false;
      if (!q) return true;
      return [
        item.title,
        item.summary,
        ...item.tags,
        ...item.match_reasons
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, query, typeFilter, onlyRecommended]);

  const hasFilters = Boolean(query.trim() || typeFilter || onlyRecommended);

  function clearFilters() {
    setQuery("");
    setTypeFilter("");
    setOnlyRecommended(false);
  }

  async function toggleState(item: EducationItem, field: "is_saved" | "is_read") {
    try {
      await futureApi.updateEducationState(item.id, { [field]: !item[field] }, token);
      await onRefresh();
    } catch (err) {
      onBanner({ tone: "error", text: extractCareError(err, "Could not update bookmark.") });
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-claro-ink">Health Education Library</h2>
        <p className="text-xs text-slate-500">
          Plain-language reading matched to your saved profile, lab markers, and upcoming care items.
        </p>
      </div>

      <CareCard className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              className={cn(careInputClass, query ? "pl-9 pr-9" : "pl-9")}
              placeholder="Search HbA1c, cholesterol, sleep, vaccines..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setOnlyRecommended((v) => !v)}
            className={cn(
              "inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition",
              onlyRecommended
                ? "border-claro-blue bg-blue-50 text-claro-blue"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            For you
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.key || "all"}
                type="button"
                onClick={() => setTypeFilter(f.key)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition",
                  typeFilter === f.key
                    ? "bg-claro-ink text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>
              Showing <strong className="text-slate-700">{filtered.length}</strong> of {items.length} articles
            </span>
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 font-semibold text-claro-blue hover:underline"
              >
                <RotateCcw className="h-3 w-3" aria-hidden />
                Clear
              </button>
            ) : null}
          </div>
        </div>
      </CareCard>

      {filtered.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((item) => (
            <CareCard key={item.id} className="flex flex-col justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-claro-blue">
                    <BookOpen className="h-3 w-3" aria-hidden />
                    {item.content_type}
                  </span>
                  <span className="text-[11px] text-slate-400">{item.reading_minutes} min read</span>
                  {item.is_recommended ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      <Sparkles className="h-3 w-3" aria-hidden />
                      For you
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-claro-ink">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-5 text-slate-600">{item.summary}</p>
                {item.match_reasons.length ? (
                  <p className="mt-2 text-[11px] font-medium text-emerald-700">
                    Why recommended: {item.match_reasons[0]}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="truncate text-[11px] text-slate-400">{item.source_note || "Educational content"}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void toggleState(item, "is_read")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition",
                      item.is_read ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    )}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    {item.is_read ? "Read" : "Mark read"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleState(item, "is_saved")}
                    aria-label={item.is_saved ? "Remove bookmark" : "Bookmark article"}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition",
                      item.is_saved ? "bg-blue-50 text-claro-blue" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    )}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden />
                    {item.is_saved ? "Saved" : "Save"}
                  </button>
                </div>
              </div>
            </CareCard>
          ))}
        </div>
      ) : (
        <CareEmpty
          text="No articles match your current search or filter."
          action={
            hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
