"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Loader2, QrCode } from "lucide-react";

export function EmergencyQrCode({
  url,
  size = 176,
  showDownload = false,
  downloadFilename = "medclaro-emergency-qr.png"
}: {
  url: string;
  size?: number;
  showDownload?: boolean;
  downloadFilename?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    if (!url) {
      setDataUrl("");
      return;
    }

    QRCode.toDataURL(url, {
      width: Math.max(size * 3, 512),
      margin: 2,
      color: {
        dark: "#0f172a",
        light: "#ffffff"
      },
      errorCorrectionLevel: "M"
    })
      .then((generated) => {
        if (active) setDataUrl(generated);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [url, size]);

  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-400"
        style={{ width: size, height: size }}
      >
        <QrCode className="h-8 w-8" aria-hidden />
        <span className="mt-1 text-xs">QR unavailable</span>
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-2xl border border-slate-200 bg-slate-50"
        style={{ width: size, height: size }}
      >
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" aria-hidden />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <img
        src={dataUrl}
        alt="Scannable QR code for emergency medical card"
        width={size}
        height={size}
        className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm"
      />
      {showDownload ? (
        <a
          href={dataUrl}
          download={downloadFilename}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 print:hidden"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          Download PNG
        </a>
      ) : null}
    </div>
  );
}
