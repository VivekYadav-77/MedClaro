"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

export default function FutureRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/future-scope");
  }, [router]);

  return (
    <main className="mx-auto max-w-xl px-6 py-16 text-center">
      <p className="text-sm font-semibold text-indigo-700">Moved to Admin Console</p>
      <h1 className="mt-2 text-2xl font-semibold text-claro-ink">Opening Future Scope...</h1>
      <p className="mt-2 text-sm text-slate-600">
        Hospitals, Pharmacy, and future partner roadmap planning now live exclusively inside the MedClaro Admin Console.
      </p>
      <Link
        href="/admin/future-scope"
        className="mt-6 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white"
      >
        Open Future Scope
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </main>
  );
}
