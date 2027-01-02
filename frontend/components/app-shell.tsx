"use client";

import {
  Activity,
  Bell,
  ChevronDown,
  CircleHelp,
  FileText,
  HeartPulse,
  Home,
  Languages,
  LogOut,
  Menu,
  Pill,
  QrCode,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Stethoscope,
  Type,
  UserCog,
  UserRound,
  Users,
  Volume2,
  X,
  type LucideIcon
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { StatusBadge, Tooltip } from "@/components/design-system";
import { UserAvatar } from "@/components/user-avatar";
import { useAccessibilityPreferences } from "@/lib/accessibility";
import { apiGet } from "@/lib/api";
import { getUserDisplayName, getUserFirstName, isAdminUser, useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
};

const primaryNavItems: NavItem[] = [
  { href: "/hub", label: "Health Hub", shortLabel: "Hub", icon: Home },
  { href: "/care", label: "Care Center", shortLabel: "Care", icon: Stethoscope },
  { href: "/profile", label: "Profile", icon: HeartPulse },
  { href: "/documents", label: "Medical Vault", shortLabel: "Vault", icon: FileText },
  { href: "/reports", label: "Report Insights", shortLabel: "Reports", icon: FileText },
  { href: "/prescriptions", label: "Medicines", icon: Pill },
  { href: "/trends", label: "Timeline & Trends", shortLabel: "Trends", icon: Activity },
  { href: "/daily", label: "Daily Health", shortLabel: "Daily", icon: HeartPulse },
  { href: "/family", label: "Family Care", shortLabel: "Family", icon: Users },
  { href: "/accessibility", label: "Access & Language", shortLabel: "Access", icon: Languages }
];

const secondaryNavItems: NavItem[] = [
  { href: "/account", label: "Account", icon: UserCog },
  { href: "/accessibility", label: "Settings", icon: Settings },
  { href: "/medical-disclaimer", label: "Help & Safety", icon: CircleHelp }
];

const adminNavItem: NavItem = { href: "/admin", label: "Admin Panel", icon: Shield };

const mobileNavItems = primaryNavItems.slice(0, 5);
const seniorNavHrefs = new Set(["/hub", "/reports", "/prescriptions", "/family", "/accessibility"]);

export function AppShell({ children }: { children: React.ReactNode }) {
  const { preference } = useAccessibilityPreferences();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const gridClass = preference.senior_mode
    ? "md:grid-cols-[72px_1fr] xl:grid-cols-[248px_1fr]"
    : "md:grid-cols-[72px_1fr] xl:grid-cols-[288px_1fr]";

  return (
    <div className={cn("min-h-screen bg-claro-background md:grid", gridClass)}>
      <SideNav />
      <TabletRail />

      <div className="min-w-0 pb-20 md:pb-0">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <main className="min-w-0">{children}</main>
      </div>

      <MobileMenu open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />
      <MobileNav />
    </div>
  );
}

export function SideNav() {
  const pathname = usePathname();
  const { preference } = useAccessibilityPreferences();
  const { token, user } = useSession();
  const [inviteBadge, setInviteBadge] = useState(0);
  const navItems = preference.senior_mode
    ? primaryNavItems.filter((item) => seniorNavHrefs.has(item.href))
    : primaryNavItems;
  const visibleSecondary = isAdminUser(user) ? [...secondaryNavItems, adminNavItem] : secondaryNavItems;

  useEffect(() => {
    if (!token) {
      setInviteBadge(0);
      return;
    }
    let active = true;
    apiGet<Array<{ token: string }>>("/family-care/invitations/pending/", token)
      .then((list) => {
        if (active) setInviteBadge(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => {
        // Silent — navigation badge is non-critical.
      });
    return () => {
      active = false;
    };
  }, [token, pathname]);

  return (
    <aside className="hidden border-r border-claro-border bg-white shadow-shell print:hidden xl:block">
      <div className="sticky top-0 flex h-screen flex-col">
        <BrandBlock />

        <nav className="flex-1 space-y-7 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
          <NavSection title="Primary">
            {navItems.map((item) => (
              <NavLink
                item={item}
                key={item.href}
                active={pathname === item.href}
                badge={item.href === "/family" ? inviteBadge : 0}
              />
            ))}
          </NavSection>

          <NavSection title="Secondary">
            {visibleSecondary.map((item) => (
              <NavLink item={item} key={item.href} active={pathname === item.href || (item.href === "/admin" && pathname.startsWith("/admin"))} compact />
            ))}
          </NavSection>
        </nav>

        <SafetyPanel />
      </div>
    </aside>
  );
}

export function TabletRail() {
  const pathname = usePathname();
  const { preference } = useAccessibilityPreferences();
  const navItems = preference.senior_mode
    ? primaryNavItems.filter((item) => seniorNavHrefs.has(item.href))
    : primaryNavItems;

  return (
    <aside className="hidden border-r border-claro-border bg-white shadow-shell md:block xl:hidden">
      <div className="sticky top-0 flex h-screen flex-col items-center gap-3 py-4">
        <Link
          className="grid h-11 w-11 place-items-center rounded-md bg-claro-blue text-white"
          href="/hub"
          aria-label="MedClaro Health Hub"
        >
          <HeartPulse className="h-5 w-5" aria-hidden />
        </Link>

        <nav className="flex flex-1 flex-col gap-2" aria-label="Compact primary navigation">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Tooltip label={item.label} key={item.href}>
                <Link
                  className={cn(
                    "grid h-11 w-11 place-items-center rounded-md transition",
                    isActive
                      ? "bg-blue-50 text-claro-blue"
                      : "text-slate-600 hover:bg-slate-100 hover:text-claro-ink"
                  )}
                  href={item.href}
                  aria-label={item.label}
                >
                  <item.icon className="h-5 w-5" aria-hidden />
                </Link>
              </Tooltip>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}

export function TopBar({ onOpenMobileMenu }: { onOpenMobileMenu: () => void }) {
  const { isReady, isSignedIn } = useSession();

  return (
    <header className="sticky top-0 z-20 border-b border-claro-border bg-white/95 shadow-shell backdrop-blur">
      <div className="flex min-h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-slate-300 text-slate-700 md:hidden"
            type="button"
            aria-label="Open navigation menu"
            onClick={onOpenMobileMenu}
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>

          <Link className="flex items-center gap-2 md:hidden" href="/hub">
            <HeartPulse className="h-5 w-5 text-claro-blue" aria-hidden />
            <span className="font-semibold text-claro-ink">MedClaro</span>
          </Link>

          <div className="hidden min-h-11 w-[min(42vw,520px)] items-center gap-2 rounded-md border border-claro-border bg-claro-muted px-3 text-sm text-slate-500 sm:flex">
            <Search className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">Search documents, medicines, timeline, and education</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TopIcon href="/family" label="Emergency profile">
            <QrCode className="h-4 w-4" aria-hidden />
          </TopIcon>
          <AccessibilityMenu />
          <button
            className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
            type="button"
            aria-label="Notifications"
          >
            <Bell className="h-4 w-4" aria-hidden />
          </button>

          {isReady && isSignedIn ? (
            <AccountMenu />
          ) : (
            <Link
              className="inline-flex min-h-11 items-center rounded-md bg-claro-blue px-3 text-sm font-semibold text-white hover:bg-blue-700"
              href="/signin"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function AccountMenu() {
  const { user, signOut } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const fullName = getUserDisplayName(user);
  const shortName = getUserFirstName(user) || fullName;

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        aria-label="Open account menu"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-2.5 text-sm font-semibold text-claro-ink transition hover:border-slate-300 hover:bg-slate-50"
      >
        <UserAvatar user={user} size="sm" />
        <span className="hidden max-w-[120px] truncate sm:inline">{shortName}</span>
        <ChevronDown
          className={cn("h-4 w-4 text-slate-400 transition", open && "rotate-180")}
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-12 z-40 w-[min(86vw,272px)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
            <UserAvatar user={user} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-claro-ink">{fullName}</p>
              <p className="truncate text-xs text-slate-500">
                {user?.email || (user?.username ? `@${user.username}` : "")}
              </p>
            </div>
          </div>

          <div className="p-1.5">
            <Link
              role="menuitem"
              href="/account"
              onClick={() => setOpen(false)}
              className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 hover:text-claro-ink"
            >
              <UserCog className="h-4 w-4 text-claro-blue" aria-hidden />
              Account settings
            </Link>
            <Link
              role="menuitem"
              href="/profile"
              onClick={() => setOpen(false)}
              className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 hover:text-claro-ink"
            >
              <UserRound className="h-4 w-4 text-claro-mint" aria-hidden />
              Health profile
            </Link>
            <Link
              role="menuitem"
              href="/accessibility"
              onClick={() => setOpen(false)}
              className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 hover:text-claro-ink"
            >
              <Settings className="h-4 w-4 text-slate-500" aria-hidden />
              Access &amp; language
            </Link>
            {isAdminUser(user) ? (
              <Link
                role="menuitem"
                href="/admin"
                onClick={() => setOpen(false)}
                className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50"
              >
                <Shield className="h-4 w-4" aria-hidden />
                Admin Panel
              </Link>
            ) : null}
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setOpen(false);
                signOut();
                router.push("/signin");
              }}
              className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-claro-rose transition hover:bg-rose-50"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { preference } = useAccessibilityPreferences();
  const { user } = useSession();
  const navItems = preference.senior_mode
    ? primaryNavItems.filter((item) => seniorNavHrefs.has(item.href))
    : primaryNavItems;
  const visibleSecondary = isAdminUser(user) ? [...secondaryNavItems, adminNavItem] : secondaryNavItems;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/40 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
      <div className="flex h-full w-[min(84vw,340px)] flex-col bg-white shadow-xl">
        <div className="flex min-h-16 items-center justify-between border-b border-claro-border px-4">
          <Link className="flex items-center gap-2" href="/hub" onClick={onClose}>
            <HeartPulse className="h-5 w-5 text-claro-blue" aria-hidden />
            <span className="font-semibold text-claro-ink">MedClaro</span>
          </Link>
          <button className="grid h-11 w-11 place-items-center rounded-md text-slate-700 hover:bg-slate-100" type="button" onClick={onClose} aria-label="Close navigation menu">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="Mobile navigation menu">
          <NavSection title="Primary">
            {navItems.map((item) => (
              <MobileMenuLink item={item} key={item.href} active={pathname === item.href} onClose={onClose} />
            ))}
          </NavSection>
          <NavSection title="Secondary">
            {visibleSecondary.map((item) => (
              <MobileMenuLink item={item} key={item.href} active={pathname === item.href} onClose={onClose} />
            ))}
          </NavSection>
        </nav>

        <div className="border-t border-claro-border p-4">
          <SafetyPanel />
        </div>
      </div>
    </div>
  );
}

function MobileMenuLink({
  active,
  item,
  onClose
}: {
  active: boolean;
  item: NavItem;
  onClose: () => void;
}) {
  return (
    <Link
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold transition",
        active ? "bg-blue-50 text-claro-blue" : "text-slate-700 hover:bg-slate-100"
      )}
      href={item.href}
      onClick={onClose}
    >
      <item.icon className="h-4 w-4" aria-hidden />
      {item.label}
    </Link>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const { preference } = useAccessibilityPreferences();
  const navItems = preference.senior_mode
    ? primaryNavItems.filter((item) => seniorNavHrefs.has(item.href)).slice(0, 5)
    : mobileNavItems;

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-claro-border bg-white shadow-shell md:hidden"
      aria-label="Mobile primary navigation"
    >
      {navItems.map((item) => {
        const isActive = pathname === item.href;
        return (
          <Link
            className={cn(
              "flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-xs font-semibold",
              isActive ? "text-claro-blue" : "text-slate-600"
            )}
            href={item.href}
            key={item.href}
          >
            <item.icon className="h-5 w-5" aria-hidden />
            <span className="truncate">{item.shortLabel ?? item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function AccessibilityMenu() {
  const [open, setOpen] = useState(false);
  const { error, isLoading, preference, updatePreference } = useAccessibilityPreferences();

  return (
    <div className="relative">
      <Tooltip label="Language and accessibility">
        <button
          className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
          type="button"
          aria-label="Open accessibility menu"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          <Languages className="h-4 w-4" aria-hidden />
        </button>
      </Tooltip>
      {open ? (
        <div className="absolute right-0 top-12 z-40 w-[min(90vw,360px)] rounded-md border border-claro-border bg-white p-4 shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-claro-ink">Accessibility</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Changes apply across MedClaro.
              </p>
            </div>
            <StatusBadge tone={preference.senior_mode ? "success" : "neutral"}>
              {preference.senior_mode ? "senior" : "standard"}
            </StatusBadge>
          </div>
          <div className="mt-4 space-y-3">
            <MenuToggle
              label="Senior Mode"
              checked={preference.senior_mode}
              onChange={(checked) =>
                updatePreference({
                  senior_mode: checked,
                  simplified_dashboard: checked ? true : preference.simplified_dashboard,
                  large_text: checked && preference.large_text === "standard" ? "large" : preference.large_text
                })
              }
            />
            <MenuToggle
              label="High contrast"
              checked={preference.high_contrast}
              onChange={(checked) => updatePreference({ high_contrast: checked })}
            />
            <MenuToggle
              label="Reduce motion"
              checked={preference.reduce_motion}
              onChange={(checked) => updatePreference({ reduce_motion: checked })}
            />
            <MenuToggle
              label="Read aloud"
              checked={preference.read_aloud_reports}
              onChange={(checked) => updatePreference({ read_aloud_reports: checked, voice_summaries: checked || preference.voice_summaries })}
            />
            <label className="block text-sm font-medium text-slate-700">
              Text size
              <select
                className="mt-2 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                value={preference.large_text}
                onChange={(event) => updatePreference({ large_text: event.target.value })}
              >
                <option value="standard">Standard</option>
                <option value="large">Large</option>
                <option value="extra_large">Extra large</option>
              </select>
            </label>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-700" href="/accessibility" onClick={() => setOpen(false)}>
              <Type className="h-4 w-4" aria-hidden />
              Settings
            </Link>
            <Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-claro-blue px-3 text-sm font-semibold text-white" href="/family" onClick={() => setOpen(false)}>
              <Volume2 className="h-4 w-4" aria-hidden />
              Emergency
            </Link>
          </div>
          {isLoading ? <p className="mt-3 text-sm text-slate-500">Saving preferences...</p> : null}
          {error ? <p className="mt-3 text-sm font-medium text-claro-rose">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function MenuToggle({
  checked,
  label,
  onChange
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-claro-border px-3 py-2 text-sm font-semibold text-claro-ink">
      {label}
      <input className="h-5 w-5" type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function BrandBlock() {
  return (
    <div className="border-b border-claro-border px-5 py-5">
      <Link className="flex items-center gap-3" href="/hub">
        <span className="grid h-11 w-11 place-items-center rounded-md bg-claro-blue text-white">
          <HeartPulse className="h-5 w-5" aria-hidden />
        </span>
        <span>
          <span className="block text-lg font-semibold text-claro-ink">MedClaro</span>
          <span className="block text-sm text-slate-500">Health intelligence</span>
        </span>
      </Link>
    </div>
  );
}

function NavSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </h2>
      <div className="mt-2 space-y-1">{children}</div>
    </section>
  );
}

function NavLink({
  item,
  active,
  compact = false,
  badge = 0
}: {
  item: NavItem;
  active: boolean;
  compact?: boolean;
  badge?: number;
}) {
  return (
    <Link
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold transition",
        active ? "bg-blue-50 text-claro-blue" : "text-slate-700 hover:bg-slate-100",
        compact && "text-sm font-medium"
      )}
      href={item.href}
    >
      <item.icon className="h-4 w-4" aria-hidden />
      <span className="flex-1 truncate">{item.label}</span>
      {badge > 0 ? (
        <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

function SafetyPanel() {
  return (
    <div className="border-t border-claro-border p-4">
      <div className="rounded-md border border-claro-border bg-claro-muted p-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-claro-ink">
          <ShieldCheck className="h-4 w-4 text-claro-mint" aria-hidden />
          Not a diagnosis
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          MedClaro explains records, flags uncertainty, and prepares questions for
          qualified care.
        </p>
      </div>
    </div>
  );
}

function TopIcon({
  href,
  label,
  children
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={label}>
      <Link
        className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100"
        href={href}
        aria-label={label}
      >
        {children}
      </Link>
    </Tooltip>
  );
}
