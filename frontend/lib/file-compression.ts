export type CompressionMode = "balanced" | "compact" | "original";

export type CompressionResult = {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
  savedPercent: number;
  wasCompressed: boolean;
  note: string;
};

const COMPRESSIBLE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const PRESETS: Record<Exclude<CompressionMode, "original">, { maxDim: number; quality: number }> = {
  balanced: { maxDim: 1800, quality: 0.78 },
  compact: { maxDim: 1280, quality: 0.62 }
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function compressFileForUpload(
  file: File,
  mode: CompressionMode = "balanced",
  options?: { maxDimOverride?: number; qualityOverride?: number }
): Promise<CompressionResult> {
  const originalBytes = file.size;
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isDocx = file.name.toLowerCase().endsWith(".docx");

  if (mode === "original") {
    return {
      file,
      originalBytes,
      compressedBytes: originalBytes,
      savedBytes: 0,
      savedPercent: 0,
      wasCompressed: false,
      note: "Original quality selected."
    };
  }

  if (!COMPRESSIBLE_IMAGE_TYPES.has(file.type)) {
    return {
      file,
      originalBytes,
      compressedBytes: originalBytes,
      savedBytes: 0,
      savedPercent: 0,
      wasCompressed: false,
      note:
        isPdf || isDocx
          ? "Lossless server-side optimization runs automatically on upload."
          : "File uploaded as-is."
    };
  }

  try {
    const preset = PRESETS[mode];
    const maxDim = options?.maxDimOverride ?? preset.maxDim;
    const quality = options?.qualityOverride ?? preset.quality;

    const img = await loadImage(file);
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, "image/webp", quality);
    let ext = ".webp";
    let outMime = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", quality);
      ext = ".jpg";
      outMime = "image/jpeg";
    }

    if (!blob || blob.size >= originalBytes) {
      return {
        file,
        originalBytes,
        compressedBytes: originalBytes,
        savedBytes: 0,
        savedPercent: 0,
        wasCompressed: false,
        note: "Already well-optimized — keeping original file."
      };
    }

    const baseName = file.name.replace(/\.[^/.]+$/, "");
    const compressedFile = new File([blob], `${baseName}${ext}`, {
      type: outMime,
      lastModified: Date.now()
    });
    const savedBytes = originalBytes - compressedFile.size;
    const savedPercent = Math.round((savedBytes / originalBytes) * 100);

    return {
      file: compressedFile,
      originalBytes,
      compressedBytes: compressedFile.size,
      savedBytes,
      savedPercent,
      wasCompressed: true,
      note: `Compressed to ${ext.slice(1).toUpperCase()} (${width}×${height}) · saved ${savedPercent}%`
    };
  } catch {
    return {
      file,
      originalBytes,
      compressedBytes: originalBytes,
      savedBytes: 0,
      savedPercent: 0,
      wasCompressed: false,
      note: "Could not compress in browser — uploading original."
    };
  }
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}
