"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/ui";

export type ToastTone = "success" | "error" | "info" | "warning";

export type ToastOptions = {
  tone?: ToastTone;
  title?: string;
  message: string;
  duration?: number;
};

type ToastItem = {
  id: number;
  tone: ToastTone;
  title: string;
  message: string;
  duration: number;
  createdAt: number;
};

type ToastContextValue = {
  show: (options: ToastOptions) => number;
  success: (message: string, title?: string) => number;
  error: (message: string, title?: string) => number;
  info: (message: string, title?: string) => number;
  warning: (message: string, title?: string) => number;
  dismiss: (id: number) => void;
  clearAll: () => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_META: Record<
  ToastTone,
  {
    defaultTitle: string;
    icon: typeof CheckCircle2;
    iconWrap: string;
    bar: string;
    ring: string;
    defaultDuration: number;
  }
> = {
  success: {
    defaultTitle: "Saved",
    icon: CheckCircle2,
    iconWrap: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/80",
    bar: "bg-emerald-500",
    ring: "ring-emerald-200/70",
    defaultDuration: 4000
  },
  error: {
    defaultTitle: "Something went wrong",
    icon: AlertCircle,
    iconWrap: "bg-rose-50 text-rose-600 ring-1 ring-rose-200/80",
    bar: "bg-rose-500",
    ring: "ring-rose-200/70",
    defaultDuration: 6500
  },
  warning: {
    defaultTitle: "Heads up",
    icon: AlertTriangle,
    iconWrap: "bg-amber-50 text-amber-600 ring-1 ring-amber-200/80",
    bar: "bg-amber-500",
    ring: "ring-amber-200/70",
    defaultDuration: 5500
  },
  info: {
    defaultTitle: "Notice",
    icon: Info,
    iconWrap: "bg-blue-50 text-claro-blue ring-1 ring-blue-200/80",
    bar: "bg-claro-blue",
    ring: "ring-blue-200/70",
    defaultDuration: 4200
  }
};

const MAX_TOASTS = 4;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setToasts([]);
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const tone: ToastTone = options.tone ?? "info";
    const meta = TONE_META[tone];
    const message = options.message.trim();
    if (!message) return 0;

    const id = idRef.current++;
    const nextItem: ToastItem = {
      id,
      tone,
      title: options.title?.trim() || meta.defaultTitle,
      message,
      duration: options.duration ?? meta.defaultDuration,
      createdAt: Date.now()
    };

    setToasts((prev) => {
      // Replace duplicate toast with same tone + message to avoid spam stacking.
      const deduped = prev.filter(
        (existing) => !(existing.tone === tone && existing.message === message)
      );
      return [nextItem, ...deduped].slice(0, MAX_TOASTS);
    });

    return id;
  }, []);

  const success = useCallback(
    (message: string, title?: string) => show({ tone: "success", message, title }),
    [show]
  );
  const error = useCallback(
    (message: string, title?: string) => show({ tone: "error", message, title }),
    [show]
  );
  const info = useCallback(
    (message: string, title?: string) => show({ tone: "info", message, title }),
    [show]
  );
  const warning = useCallback(
    (message: string, title?: string) => show({ tone: "warning", message, title }),
    [show]
  );

  const value = useMemo<ToastContextValue>(
    () => ({ show, success, error, info, warning, dismiss, clearAll }),
    [show, success, error, info, warning, dismiss, clearAll]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Always above modals, drawers, and document viewer */}
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className="pointer-events-none fixed inset-x-3 top-4 z-[90] flex flex-col items-stretch gap-2.5 sm:inset-x-auto sm:right-5 sm:top-5 sm:w-full sm:max-w-[380px] print:hidden"
      >
        {toasts.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({
  item,
  onDismiss
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.duration);
  const startedAtRef = useRef(Date.now());
  const meta = TONE_META[item.tone];
  const Icon = meta.icon;

  useEffect(() => {
    if (paused) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      return;
    }

    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => onDismiss(item.id), remainingRef.current);
    return () => window.clearTimeout(timer);
  }, [paused, item.id, onDismiss]);

  return (
    <div
      role={item.tone === "error" || item.tone === "warning" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        "toast-enter pointer-events-auto relative overflow-hidden rounded-2xl bg-white/95 p-3.5 shadow-[0_14px_38px_rgba(15,23,42,0.14)] ring-1 backdrop-blur-md",
        meta.ring
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl",
            meta.iconWrap
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
        </span>

        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-xs font-semibold tracking-tight text-claro-ink">
            {item.title}
          </p>
          <p className="mt-0.5 break-words text-[13px] leading-5 text-slate-600">
            {item.message}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>

      {/* Subtle auto-dismiss progress bar */}
      <div className="absolute inset-x-0 bottom-0 h-[2.5px] bg-slate-100">
        <div
          className={cn("h-full origin-left", meta.bar)}
          style={{
            animation: `toast-progress ${item.duration}ms linear forwards`,
            animationPlayState: paused ? "paused" : "running"
          }}
        />
      </div>
    </div>
  );
}

const NOOP_TOAST: ToastContextValue = {
  show: () => 0,
  success: () => 0,
  error: () => 0,
  info: () => 0,
  warning: () => 0,
  dismiss: () => {},
  clearAll: () => {}
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  return ctx ?? NOOP_TOAST;
}

/**
 * Drop-in bridge that turns legacy inline state banners (`errorMsg`, `successMsg`, `banner`)
 * into sleek floating global toasts above modals with zero layout shift.
 */
export function ToastNotice({
  tone = "info",
  title,
  message,
  onDismiss
}: {
  tone?: ToastTone;
  title?: string;
  message?: string | null;
  onDismiss?: () => void;
}) {
  const toast = useToast();
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!message || !message.trim()) return;
    toast.show({ tone, title, message });
    onDismissRef.current?.();
  }, [tone, title, message, toast]);

  return null;
}
