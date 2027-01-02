"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  PanelLeft,
  Printer,
  RotateCw,
  Scan,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { API_URL } from "@/lib/api";
import { cn } from "@/lib/ui";

type DocumentViewerProps = {
  open: boolean;
  documentId: number | null;
  title: string;
  filename?: string;
  contentType?: string;
  token: string;
  previewUrlOverride?: string | null;
  onClose: () => void;
};

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

export function DocumentViewer({
  open,
  documentId,
  title,
  filename,
  contentType,
  token,
  previewUrlOverride,
  onClose
}: DocumentViewerProps) {
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<ArrayBuffer | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [mime, setMime] = useState("");
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [renderingPdf, setRenderingPdf] = useState(false);
  const [error, setError] = useState("");
  const [pdfError, setPdfError] = useState("");

  // Viewer controls
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<"width" | "custom">("width");
  const [rotation, setRotation] = useState(0);
  const [showThumbs, setShowThumbs] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [containerWidth, setContainerWidth] = useState(860);

  const isPdf = useMemo(
    () => mime.includes("pdf") || (filename || "").toLowerCase().endsWith(".pdf"),
    [mime, filename]
  );
  const isImage = useMemo(
    () => mime.startsWith("image/") || /\.(png|jpg|jpeg|webp|gif)$/i.test(filename || ""),
    [mime, filename]
  );

  // Track viewer container width for crisp Fit Width calculation
  useEffect(() => {
    if (!open) return;
    const node = scrollAreaRef.current;
    if (!node) return;
    const measure = () => {
      const padding = window.innerWidth >= 640 ? 64 : 28;
      setContainerWidth(Math.max(280, node.clientWidth - padding));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [open, showThumbs, fullscreen]);

  // Fetch file bytes with authenticated token
  useEffect(() => {
    if (!open || !documentId) return;

    let active = true;
    let objectUrl: string | null = null;

    setLoading(true);
    setError("");
    setPdfError("");
    setBlobUrl(null);
    setPdfBytes(null);
    setPdfDoc(null);
    setNumPages(0);
    setCurrentPage(1);
    setPageInput("1");
    setZoom(1);
    setFitMode("width");
    setRotation(0);
    setShowThumbs(false);
    setFileSize(null);

    const targetUrl = previewUrlOverride || `${API_URL}/documents/${documentId}/preview/`;
    fetch(targetUrl, {
      headers: token ? { Authorization: `Token ${token}` } : undefined
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load file preview.");
        const detectedType = (response.headers.get("content-type") || contentType || "").toLowerCase();
        const blob = await response.blob();
        if (!active) return;

        objectUrl = URL.createObjectURL(blob);
        setMime(detectedType);
        setFileSize(blob.size);
        setBlobUrl(objectUrl);

        if (detectedType.includes("pdf") || (filename || "").toLowerCase().endsWith(".pdf")) {
          const buf = await blob.arrayBuffer();
          if (!active) return;
          setPdfBytes(buf);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load the document preview. You can still try downloading it.");
        setLoading(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, documentId, token, contentType, filename, previewUrlOverride]);

  // Parse PDF with pdfjs-dist (self-hosted worker)
  useEffect(() => {
    if (!open || !pdfBytes) return;

    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
    setRenderingPdf(true);
    setPdfError("");

    import("pdfjs-dist")
      .then(async (pdfjs) => {
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        loadingTask = pdfjs.getDocument({ data: pdfBytes.slice(0) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          void doc.destroy().catch(() => {});
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setCurrentPage(1);
        setPageInput("1");
      })
      .catch(() => {
        if (!cancelled) {
          setPdfError("This PDF couldn't be rendered inline. Use Open in tab or Download above.");
        }
      })
      .finally(() => {
        if (!cancelled) setRenderingPdf(false);
      });

    return () => {
      cancelled = true;
      const docToDestroy = loadedDoc;
      loadedDoc = null;
      if (docToDestroy) {
        setPdfDoc((curr) => (curr === docToDestroy ? null : curr));
        // Defer destroy so any in-flight child effect sees cancellation before transport teardown.
        window.setTimeout(() => {
          void docToDestroy.destroy().catch(() => {});
        }, 0);
      } else if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [open, pdfBytes]);

  // Sync page number input
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const handleDownload = useCallback(() => {
    if (!blobUrl) return;
    const link = window.document.createElement("a");
    link.href = blobUrl;
    link.download = filename || (isPdf ? `${title}.pdf` : title);
    link.click();
  }, [blobUrl, filename, isPdf, title]);

  const handlePrint = useCallback(() => {
    if (!blobUrl) return;
    const win = window.open(blobUrl, "_blank", "noopener,noreferrer");
    if (win) {
      win.addEventListener("load", () => {
        try {
          win.print();
        } catch {
          // Ignore cross-origin/browser print restrictions.
        }
      });
    }
  }, [blobUrl]);

  const jumpToPage = useCallback(
    (target: number) => {
      if (!numPages) return;
      const clamped = Math.max(1, Math.min(numPages, target));
      setCurrentPage(clamped);
      const el = pageRefs.current[clamped];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [numPages]
  );

  const zoomIn = useCallback(() => {
    setFitMode("custom");
    setZoom((curr) => {
      const next = ZOOM_STEPS.find((s) => s > curr + 0.01);
      return next ?? Math.min(3, Number((curr + 0.25).toFixed(2)));
    });
  }, []);

  const zoomOut = useCallback(() => {
    setFitMode("custom");
    setZoom((curr) => {
      const prev = [...ZOOM_STEPS].reverse().find((s) => s < curr - 0.01);
      return prev ?? Math.max(0.4, Number((curr - 0.25).toFixed(2)));
    });
  }, []);

  const resetFitWidth = useCallback(() => {
    setFitMode("width");
    setZoom(1);
  }, []);

  const rotateCw = useCallback(() => {
    setRotation((r) => (r + 90) % 360);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open || !documentId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (event.key === "Escape") {
        if (fullscreen) setFullscreen(false);
        else onClose();
      } else if (isPdf && numPages > 1 && event.key === "ArrowRight") {
        event.preventDefault();
        jumpToPage(currentPage + 1);
      } else if (isPdf && numPages > 1 && event.key === "ArrowLeft") {
        event.preventDefault();
        jumpToPage(currentPage - 1);
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomIn();
      } else if (event.key === "-") {
        event.preventDefault();
        zoomOut();
      } else if (event.key === "0") {
        event.preventDefault();
        resetFitWidth();
      } else if (event.key === "r" || event.key === "R") {
        event.preventDefault();
        rotateCw();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    open,
    documentId,
    fullscreen,
    isPdf,
    numPages,
    currentPage,
    onClose,
    jumpToPage,
    zoomIn,
    zoomOut,
    resetFitWidth,
    rotateCw
  ]);

  // Update current page as user scrolls through a multi-page PDF
  useEffect(() => {
    if (!isPdf || numPages <= 1) return;
    const root = scrollAreaRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const p = Number(visible[0].target.getAttribute("data-page-number"));
          if (p) setCurrentPage(p);
        }
      },
      { root, threshold: [0.35, 0.6] }
    );

    for (let i = 1; i <= numPages; i++) {
      const node = pageRefs.current[i];
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [isPdf, numPages, pdfDoc]);

  if (!open || !documentId) return null;

  const formattedSize =
    fileSize == null
      ? ""
      : fileSize < 1024 * 1024
        ? `${Math.max(1, Math.round(fileSize / 1024))} KB`
        : `${(fileSize / (1024 * 1024)).toFixed(2)} MB`;

  const displayTypeLabel = isPdf ? "PDF" : isImage ? "Image" : "File";
  const showControls = Boolean(blobUrl && !loading && !error && ((isPdf && pdfDoc) || isImage));

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 grid place-items-center bg-slate-950/60 backdrop-blur-[3px] print:hidden",
        fullscreen ? "p-0" : "p-3 sm:p-5"
      )}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${title}`}
      onClick={onClose}
    >
      <div
        className={cn(
          "flex flex-col overflow-hidden bg-white shadow-2xl transition-all",
          fullscreen
            ? "h-screen w-screen rounded-none"
            : "h-[min(90vh,900px)] w-full max-w-5xl rounded-2xl border border-slate-200/90"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Clean Header */}
        <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                isPdf
                  ? "bg-blue-50 text-claro-blue"
                  : isImage
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
              )}
            >
              {isImage ? (
                <FileImage className="h-4.5 w-4.5" aria-hidden />
              ) : (
                <FileText className="h-4.5 w-4.5" aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-claro-ink">{title}</h2>
                <span className="hidden shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 sm:inline-flex">
                  {displayTypeLabel}
                  {isPdf && numPages > 0 ? ` · ${numPages} ${numPages === 1 ? "pg" : "pgs"}` : ""}
                  {formattedSize ? ` · ${formattedSize}` : ""}
                </span>
              </div>
              {filename ? (
                <p className="truncate text-[11px] text-slate-500">{filename}</p>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {blobUrl ? (
              <>
                {isPdf || isImage ? (
                  <button
                    type="button"
                    onClick={handlePrint}
                    title="Print document"
                    className="hidden h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 md:inline-flex"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden />
                    <span>Print</span>
                  </button>
                ) : null}
                <a
                  href={blobUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open in new tab"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Open</span>
                </a>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  <span className="hidden sm:inline">Download</span>
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setFullscreen((f) => !f)}
              title={fullscreen ? "Exit fullscreen" : "Expand fullscreen"}
              aria-label={fullscreen ? "Exit fullscreen" : "Expand fullscreen"}
              className="hidden h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:grid"
            >
              {fullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-4.5 w-4.5" aria-hidden />
            </button>
          </div>
        </header>

        {/* Sleek Light Toolbar */}
        {showControls ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-slate-50/90 px-4 py-2 sm:px-5">
            {/* Left: Thumbnails + Page Navigation */}
            <div className="flex items-center gap-2">
              {isPdf && numPages > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowThumbs((v) => !v)}
                    aria-label="Toggle page thumbnails"
                    title="Toggle page thumbnails"
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition",
                      showThumbs
                        ? "border-blue-200 bg-blue-50 text-claro-blue"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    <PanelLeft className="h-3.5 w-3.5" aria-hidden />
                    <span className="hidden sm:inline">Pages</span>
                  </button>

                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-0.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => jumpToPage(currentPage - 1)}
                      aria-label="Previous page"
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden />
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label="Page number"
                      value={pageInput}
                      onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
                      onBlur={() => {
                        const parsed = Number(pageInput);
                        if (parsed >= 1 && parsed <= numPages) jumpToPage(parsed);
                        else setPageInput(String(currentPage));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const parsed = Number(pageInput);
                          if (parsed >= 1 && parsed <= numPages) jumpToPage(parsed);
                          else setPageInput(String(currentPage));
                        }
                      }}
                      className="w-8 rounded border border-slate-200 bg-slate-50 py-0.5 text-center text-xs font-semibold text-claro-ink outline-none focus:border-claro-blue focus:bg-white"
                    />
                    <span className="pr-1 text-xs text-slate-500">/ {numPages}</span>
                    <button
                      type="button"
                      disabled={currentPage >= numPages}
                      onClick={() => jumpToPage(currentPage + 1)}
                      aria-label="Next page"
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-xs font-medium text-slate-500">
                  {isPdf ? "Page 1 of 1" : "High-resolution preview"}
                </span>
              )}
            </div>

            {/* Right: Zoom + Fit Width + Rotate */}
            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={zoomOut}
                  disabled={fitMode === "custom" && zoom <= 0.45}
                  aria-label="Zoom out"
                  title="Zoom out (-)"
                  className="grid h-7 w-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                >
                  <ZoomOut className="h-3.5 w-3.5" aria-hidden />
                </button>
                <span className="min-w-12 text-center text-xs font-semibold text-claro-ink">
                  {fitMode === "width" ? "Fit" : `${Math.round(zoom * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={zoomIn}
                  disabled={fitMode === "custom" && zoom >= 3}
                  aria-label="Zoom in"
                  title="Zoom in (+)"
                  className="grid h-7 w-7 place-items-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                >
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>

              <button
                type="button"
                onClick={resetFitWidth}
                title="Fit to width (0)"
                className={cn(
                  "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition",
                  fitMode === "width"
                    ? "border-blue-200 bg-blue-50 text-claro-blue"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                )}
              >
                <Scan className="h-3.5 w-3.5" aria-hidden />
                <span className="hidden sm:inline">Fit width</span>
              </button>

              <button
                type="button"
                onClick={rotateCw}
                title="Rotate 90° (R)"
                aria-label="Rotate clockwise"
                className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          </div>
        ) : null}

        {/* Main Viewer Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Optional Clean Light Thumbnail Rail */}
          {isPdf && pdfDoc && numPages > 1 && showThumbs ? (
            <aside className="hidden w-40 shrink-0 overflow-y-auto border-r border-slate-200/80 bg-white p-3 sm:block">
              <div className="space-y-3">
                {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                  <PdfThumbnail
                    key={pageNum}
                    pdfDoc={pdfDoc}
                    pageNumber={pageNum}
                    active={currentPage === pageNum}
                    rotation={rotation}
                    onSelect={() => jumpToPage(pageNum)}
                  />
                ))}
              </div>
            </aside>
          ) : null}

          {/* Paper Canvas Surface */}
          <div
            ref={scrollAreaRef}
            className="flex-1 overflow-auto bg-[#eef2f6] p-3.5 sm:p-8"
          >
            {loading || (isPdf && renderingPdf && !pdfDoc && !pdfError) ? (
              <div className="grid h-full place-items-center">
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-8 py-6 shadow-sm">
                  <Loader2 className="h-6 w-6 animate-spin text-claro-blue" aria-hidden />
                  <p className="text-sm font-medium text-slate-700">Preparing crisp preview…</p>
                </div>
              </div>
            ) : error ? (
              <FallbackCard
                icon={FileText}
                title="Preview unavailable"
                message={error}
              />
            ) : isPdf && pdfError ? (
              <FallbackCard
                icon={FileText}
                title="Could not render this PDF inline"
                message={pdfError}
                action={
                  blobUrl ? (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <a
                        href={blobUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        Open in tab
                      </a>
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden />
                        Download
                      </button>
                    </div>
                  ) : null
                }
              />
            ) : isPdf && pdfDoc ? (
              <div className="mx-auto flex flex-col items-center gap-5">
                {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <div
                    key={pageNum}
                    data-page-number={pageNum}
                    ref={(el) => {
                      pageRefs.current[pageNum] = el;
                    }}
                    className="flex flex-col items-center"
                  >
                    <PdfPageCanvas
                      pdfDoc={pdfDoc}
                      pageNumber={pageNum}
                      containerWidth={containerWidth}
                      fitMode={fitMode}
                      zoom={zoom}
                      rotation={rotation}
                    />
                    {numPages > 1 ? (
                      <span className="mt-2 text-[11px] font-medium text-slate-500">
                        Page {pageNum} of {numPages}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : isImage && blobUrl ? (
              <div className="flex min-h-full items-center justify-center">
                <div
                  className="rounded-xl bg-white p-2 shadow-md ring-1 ring-slate-200/80 transition-transform"
                  style={{
                    transform: `rotate(${rotation}deg)`
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={blobUrl}
                    alt={title}
                    style={
                      fitMode === "width"
                        ? { maxWidth: `${containerWidth}px`, maxHeight: "calc(82vh - 110px)" }
                        : { width: `${Math.round(containerWidth * zoom * 0.85)}px`, maxWidth: "none" }
                    }
                    className="block rounded-lg object-contain"
                  />
                </div>
              </div>
            ) : (
              <FallbackCard
                icon={FileText}
                title="Inline preview unavailable"
                message="This file format cannot be rendered inside the viewer. Use Download above to open it on your device."
                action={
                  blobUrl ? (
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                      Download file
                    </button>
                  ) : null
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function isPdfDocDestroyed(doc: PDFDocumentProxy | null): boolean {
  if (!doc) return true;
  return Boolean((doc as unknown as { destroyed?: boolean }).destroyed);
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  fitMode,
  zoom,
  rotation
}: {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  containerWidth: number;
  fitMode: "width" | "custom";
  zoom: number;
  rotation: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [rendering, setRendering] = useState(true);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);

    async function renderPage() {
      if (isPdfDocDestroyed(pdfDoc)) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || isPdfDocDestroyed(pdfDoc)) return;

        const baseViewport = page.getViewport({ scale: 1, rotation });
        const maxFitWidth = Math.min(containerWidth, 920);
        const scale =
          fitMode === "width"
            ? maxFitWidth / baseViewport.width
            : (maxFitWidth / baseViewport.width) * zoom;
        const viewport = page.getViewport({ scale, rotation });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Safe to ignore cancellation races.
          }
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        setDims({ w: Math.floor(viewport.width), h: Math.floor(viewport.height) });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch {
        // Ignore cancelled/destroyed PDF transport exceptions on rapid zoom, rotate, or Strict Mode remount.
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Safe to ignore.
        }
      }
    };
  }, [pdfDoc, pageNumber, containerWidth, fitMode, zoom, rotation]);

  return (
    <div
      className="relative overflow-hidden rounded-xl bg-white shadow-[0_8px_30px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/80"
      style={dims ? { width: `${dims.w}px`, height: `${dims.h}px` } : undefined}
    >
      <canvas ref={canvasRef} className="block" />
      {rendering && !dims ? (
        <div className="grid h-64 w-64 place-items-center text-xs text-slate-400">
          Rendering page {pageNumber}…
        </div>
      ) : null}
    </div>
  );
}

function PdfThumbnail({
  pdfDoc,
  pageNumber,
  active,
  rotation,
  onSelect
}: {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  rotation: number;
  onSelect: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: RenderTask | null = null;

    async function renderThumb() {
      if (isPdfDocDestroyed(pdfDoc)) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || isPdfDocDestroyed(pdfDoc)) return;
        const base = page.getViewport({ scale: 1, rotation });
        const scale = 112 / base.width;
        const viewport = page.getViewport({ scale, rotation });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        task = page.render({ canvasContext: ctx, viewport });
        await task.promise;
      } catch {
        // Ignore cancelled/destroyed thumbnail render.
      }
    }

    void renderThumb();

    return () => {
      cancelled = true;
      if (task) {
        try {
          task.cancel();
        } catch {
          // Safe to ignore.
        }
      }
    };
  }, [pdfDoc, pageNumber, rotation]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex w-full flex-col items-center gap-1.5"
    >
      <div
        className={cn(
          "overflow-hidden rounded-lg bg-white p-0.5 transition",
          active
            ? "shadow-sm ring-2 ring-claro-blue"
            : "ring-1 ring-slate-200 group-hover:ring-slate-300"
        )}
      >
        <canvas ref={canvasRef} className="block rounded-[6px]" />
      </div>
      <span
        className={cn(
          "text-[11px] font-medium",
          active ? "text-claro-blue" : "text-slate-500"
        )}
      >
        {pageNumber}
      </span>
    </button>
  );
}

function FallbackCard({
  icon: Icon,
  title,
  message,
  action
}: {
  icon: typeof FileText;
  title: string;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-500">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <p className="mt-3 text-sm font-semibold text-claro-ink">{title}</p>
        <p className="mt-1 text-xs leading-5 text-slate-600">{message}</p>
        {action}
      </div>
    </div>
  );
}
