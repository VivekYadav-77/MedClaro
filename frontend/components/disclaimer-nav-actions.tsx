"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useSession } from "@/lib/session";

export function DisclaimerNavActions() {
  const { isReady, isSignedIn } = useSession();

  if (isReady && isSignedIn) {
    return (
      <Link
        href="/hub"
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Back to Health Hub
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Link
        href="/signin"
        className="hidden min-h-10 items-center rounded-xl px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 sm:inline-flex"
      >
        Sign in
      </Link>
      <Link
        href="/register"
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
      >
        Get started
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </div>
  );
}
