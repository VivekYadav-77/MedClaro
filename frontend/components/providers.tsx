"use client";

import { SessionProvider } from "@/lib/session";
import { AccessibilityProvider } from "@/lib/accessibility";
import { ToastProvider } from "@/components/toast-provider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <AccessibilityProvider>
        <ToastProvider>{children}</ToastProvider>
      </AccessibilityProvider>
    </SessionProvider>
  );
}
