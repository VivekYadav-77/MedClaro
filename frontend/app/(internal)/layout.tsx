"use client";

import { LockKeyhole, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { UnauthorizedState } from "@/components/app-states";
import { isAdminUser, useSession } from "@/lib/session";

export default function InternalLayout({ children }: { children: React.ReactNode }) {
  const { isReady, isSignedIn, user } = useSession();

  if (!isReady) {
    return (
      <main className="grid min-h-screen place-items-center bg-claro-background p-6 text-sm text-slate-500">
        Checking access...
      </main>
    );
  }

  if (!isSignedIn) {
    return (
      <main className="min-h-screen bg-claro-background p-6">
        <UnauthorizedState
          action={
            <Link
              className="inline-flex min-h-11 items-center rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white"
              href="/signin"
            >
              Sign in
            </Link>
          }
        />
      </main>
    );
  }

  if (!isAdminUser(user)) {
    return (
      <main className="grid min-h-screen place-items-center bg-claro-background p-6">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-claro-rose">
            <LockKeyhole className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-claro-ink">Admin access required</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            This internal section is restricted to MedClaro administrators and is not available to regular accounts.
          </p>
          <Link
            href="/hub"
            className="mt-6 inline-flex min-h-10 items-center rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Return to Health Hub
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-indigo-200 bg-indigo-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 text-indigo-950">
            <ShieldAlert className="h-5 w-5" aria-hidden />
            <p className="font-semibold">Admin-only planning surface</p>
          </div>
          <div className="flex items-center gap-4 text-sm font-semibold">
            <Link className="text-indigo-700 hover:underline" href="/admin">
              Open Admin Console
            </Link>
            <Link className="text-slate-600 hover:text-claro-ink" href="/hub">
              Return to Health Hub
            </Link>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
