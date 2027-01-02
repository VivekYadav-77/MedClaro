"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  ScrollText,
  ServerCog,
  Shield,
  Users,
  X,
  type LucideIcon
} from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import { getUserDisplayName, isAdminUser, useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type AdminNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
};

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/users", label: "Users & Roles", icon: Users },
  { href: "/admin/future-scope", label: "Future Scope", icon: Building2, badge: "Hidden" },
  { href: "/admin/education", label: "Education CMS", icon: BookOpen },
  { href: "/admin/system", label: "System & AI Health", icon: ServerCog },
  { href: "/admin/readiness", label: "Release Readiness", icon: ClipboardCheck },
  { href: "/admin/audit", label: "Audit Logs", icon: ScrollText }
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, token, isReady, isSignedIn, refreshUser, signOut } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn || !token) {
      setVerified(true);
      return;
    }
    let active = true;
    refreshUser()
      .catch(() => undefined)
      .finally(() => {
        if (active) setVerified(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn, token]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (!isReady || !verified) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-950 text-sm text-slate-300">
        Verifying admin session...
      </main>
    );
  }

  if (!isSignedIn) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-indigo-700">
            <Shield className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-claro-ink">Admin sign in required</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Sign in with an administrator account to access the MedClaro Admin Console.
          </p>
          <Link
            href="/signin"
            className="mt-6 inline-flex min-h-10 items-center rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Sign in
          </Link>
        </div>
      </main>
    );
  }

  if (!isAdminUser(user)) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-claro-rose">
            <LockKeyhole className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="mt-4 text-xl font-semibold text-claro-ink">Restricted area</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your account does not have administrator permissions. Hospitals, Pharmacy, future scope planning, and system controls are hidden from regular users.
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

  const displayName = getUserDisplayName(user);

  const navContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-200">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <Link href="/admin" className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Shield className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-white">MedClaro Admin</p>
            <p className="text-[11px] font-medium text-indigo-300">Governance Console</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
          className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Admin navigation">
        {ADMIN_NAV_ITEMS.map((item) => {
          const active =
            item.href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition",
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden />
              <span className="flex-1 truncate">{item.label}</span>
              {item.badge ? (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                    active ? "bg-white/20 text-white" : "bg-amber-500/20 text-amber-300"
                  )}
                >
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-white/10 p-4">
        <Link
          href="/hub"
          className="flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Back to MedClaro App
        </Link>

        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <UserAvatar user={user} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{displayName}</p>
              <p className="truncate text-[10px] text-indigo-300">
                {user?.is_superuser ? "Superuser" : "Staff Admin"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              signOut();
              router.push("/signin");
            }}
            aria-label="Sign out"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[272px_1fr]">
      <aside className="hidden lg:block">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden" role="dialog" aria-modal="true">
          <div className="h-full w-[min(84vw,290px)]">{navContent}</div>
        </div>
      ) : null}

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-700 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden />
            </button>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
              <span>MedClaro Admin Console</span>
              <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 sm:inline">
                Default Django admin disabled
              </span>
            </div>
          </div>

          <Link
            href="/admin/future-scope"
            className="hidden items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 sm:inline-flex"
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden />
            Hospitals &amp; Pharmacy (Future Scope)
          </Link>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
