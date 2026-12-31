"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  HeartPulse,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  Watch
} from "lucide-react";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { CareBanner, CareCard, type VaultDocOption } from "@/components/care/care-primitives";
import { VaccinationsTab } from "@/components/care/vaccinations-tab";
import { AppointmentsTab } from "@/components/care/appointments-tab";
import { InsuranceTab } from "@/components/care/insurance-tab";
import { SecondOpinionTab } from "@/components/care/second-opinion-tab";
import { WomensHealthTab } from "@/components/care/womens-health-tab";
import { EducationTab } from "@/components/care/education-tab";
import { IntegrationsTab } from "@/components/care/integrations-tab";
import { documentsApi, profilesApi } from "@/lib/api";
import {
  futureApi,
  type Appointment,
  type ChildGrowthProfile,
  type EcosystemAuditEvent,
  type EducationItem,
  type InsurancePolicy,
  type PartnerBoundary,
  type PartnerConnection,
  type PreventiveOverview,
  type SecondOpinionRequest,
  type VaccinationRecord,
  type WearableDailySummary,
  type WearableStrategy,
  type WomensHealthRecord
} from "@/lib/future-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type CareTabKey =
  | "overview"
  | "appointments"
  | "vaccinations"
  | "insurance"
  | "second-opinion"
  | "womens-health"
  | "education"
  | "integrations";

const VALID_TABS = new Set<CareTabKey>([
  "overview",
  "appointments",
  "vaccinations",
  "insurance",
  "second-opinion",
  "womens-health",
  "education",
  "integrations"
]);

function CareCenterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { token, isReady, isSignedIn } = useSession();

  const initialParam = searchParams.get("tab") as CareTabKey | null;
  const [tab, setTab] = useState<CareTabKey>(
    initialParam && VALID_TABS.has(initialParam) ? initialParam : "overview"
  );
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [showWomensTab, setShowWomensTab] = useState(true);

  const [overview, setOverview] = useState<PreventiveOverview | null>(null);
  const [vaccinations, setVaccinations] = useState<VaccinationRecord[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [insurance, setInsurance] = useState<InsurancePolicy[]>([]);
  const [secondOpinions, setSecondOpinions] = useState<SecondOpinionRequest[]>([]);
  const [womensHealth, setWomensHealth] = useState<WomensHealthRecord[]>([]);
  const [childrenProfiles, setChildrenProfiles] = useState<ChildGrowthProfile[]>([]);
  const [education, setEducation] = useState<EducationItem[]>([]);
  const [wearableStrategy, setWearableStrategy] = useState<WearableStrategy | null>(null);
  const [wearableSummaries, setWearableSummaries] = useState<WearableDailySummary[]>([]);
  const [boundaries, setBoundaries] = useState<PartnerBoundary[]>([]);
  const [partnerConnections, setPartnerConnections] = useState<PartnerConnection[]>([]);
  const [auditEvents, setAuditEvents] = useState<EcosystemAuditEvent[]>([]);
  const [docs, setDocs] = useState<VaultDocOption[]>([]);

  useEffect(() => {
    const param = searchParams.get("tab") as CareTabKey | null;
    if (param && VALID_TABS.has(param)) {
      setTab(param);
      if (param === "womens-health") setShowWomensTab(true);
    }
  }, [searchParams]);

  const loadAll = useCallback(async (authToken: string) => {
    const [
      ov,
      vacs,
      appts,
      ins,
      sec,
      wh,
      kids,
      edu,
      ws,
      wsList,
      bnd,
      pConns,
      audits,
      vaultDocs,
      profile
    ] = await Promise.allSettled([
      futureApi.preventiveOverview(authToken),
      futureApi.listVaccinations(authToken),
      futureApi.listAppointments(authToken),
      futureApi.listInsurance(authToken),
      futureApi.listSecondOpinions(authToken),
      futureApi.listWomensHealth(authToken),
      futureApi.listChildren(authToken),
      futureApi.listEducation(authToken),
      futureApi.wearableStrategy(authToken),
      futureApi.listWearableSummaries(authToken),
      futureApi.listPartnerBoundaries(authToken),
      futureApi.listPartnerConnections(authToken),
      futureApi.auditEvents(authToken),
      documentsApi.list<VaultDocOption[]>(authToken),
      profilesApi.current<{ gender?: string } | null>(authToken)
    ]);

    if (ov.status === "fulfilled") setOverview(ov.value);
    if (vacs.status === "fulfilled") setVaccinations(vacs.value);
    if (appts.status === "fulfilled") setAppointments(appts.value);
    if (ins.status === "fulfilled") setInsurance(ins.value);
    if (sec.status === "fulfilled") setSecondOpinions(sec.value);
    if (wh.status === "fulfilled") setWomensHealth(wh.value);
    if (kids.status === "fulfilled") setChildrenProfiles(kids.value);
    if (edu.status === "fulfilled") setEducation(edu.value);
    if (ws.status === "fulfilled") setWearableStrategy(ws.value);
    if (wsList.status === "fulfilled") setWearableSummaries(wsList.value);
    if (bnd.status === "fulfilled") setBoundaries(bnd.value);
    if (pConns.status === "fulfilled") setPartnerConnections(pConns.value);
    if (audits.status === "fulfilled") setAuditEvents(audits.value);
    if (vaultDocs.status === "fulfilled") setDocs(vaultDocs.value);
    if (profile.status === "fulfilled" && profile.value?.gender === "male") {
      if (wh.status === "fulfilled" && wh.value.length === 0) {
        setShowWomensTab(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn || !token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    loadAll(token).finally(() => setLoading(false));
  }, [isReady, isSignedIn, token, loadAll]);

  const refresh = useCallback(async () => {
    if (token) await loadAll(token);
  }, [token, loadAll]);

  function selectTab(next: CareTabKey) {
    setTab(next);
    router.replace(next === "overview" ? "/care" : `/care?tab=${next}`, { scroll: false });
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading Care Center" />
      </div>
    );
  }

  if (!isSignedIn || !token) {
    return (
      <div className="p-6">
        <UnauthorizedState
          action={
            <button
              className="min-h-11 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white"
              type="button"
              onClick={() => router.push("/signin")}
            >
              Sign in
            </button>
          }
        />
      </div>
    );
  }

  const tabs: Array<{ key: CareTabKey; label: string; count?: number }> = [
    { key: "overview", label: "Overview" },
    { key: "appointments", label: "Appointments", count: appointments.filter((a) => a.status === "upcoming").length },
    { key: "vaccinations", label: "Vaccines", count: vaccinations.length },
    { key: "insurance", label: "Insurance", count: insurance.length },
    { key: "second-opinion", label: "Second Opinion", count: secondOpinions.length },
    ...(showWomensTab
      ? [{ key: "womens-health" as CareTabKey, label: "Women's Health", count: womensHealth.length }]
      : []),
    { key: "education", label: "Education" },
    { key: "integrations", label: "Wearables & Partners" }
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Preventive &amp; Personal Care</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">Care Center</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600">
            Appointments, vaccinations, insurance, second-opinion packets, health learning, wearables, and partner consents — all connected to your Health Hub, Timeline, and Medical Vault.
          </p>
        </div>

        <Link
          href="/family"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          Child Growth in Family Care
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        </Link>
      </header>

      <CareBanner banner={banner} onDismiss={() => setBanner(null)} />

      {/* Clean Tab Bar */}
      <nav className="flex gap-5 overflow-x-auto border-b border-slate-200 px-1" aria-label="Care Center sections">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => selectTab(item.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-3 text-sm font-semibold transition",
              tab === item.key
                ? "border-claro-blue text-claro-blue"
                : "border-transparent text-slate-500 hover:text-claro-ink"
            )}
          >
            {item.label}
            {item.count ? (
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                {item.count}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      {/* Overview Tab */}
      {tab === "overview" ? (
        <div className="space-y-6">
          {/* Quick Metric Tiles */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <QuickTile
              icon={CalendarClock}
              tone="bg-blue-50 text-claro-blue"
              label="Upcoming visits"
              value={overview?.counts.upcoming_appointments ?? 0}
              onClick={() => selectTab("appointments")}
            />
            <QuickTile
              icon={Syringe}
              tone="bg-emerald-50 text-claro-mint"
              label="Vaccines tracked"
              value={overview?.counts.vaccinations ?? 0}
              onClick={() => selectTab("vaccinations")}
            />
            <QuickTile
              icon={ShieldCheck}
              tone="bg-teal-50 text-teal-700"
              label="Insurance policies"
              value={overview?.counts.insurance_policies ?? 0}
              onClick={() => selectTab("insurance")}
            />
            <QuickTile
              icon={Watch}
              tone="bg-indigo-50 text-indigo-600"
              label="Wearable days logged"
              value={overview?.counts.wearable_summaries ?? 0}
              onClick={() => selectTab("integrations")}
            />
          </div>

          {/* Preventive Checklist */}
          <CareCard className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-claro-ink">Preventive Care Checklist</h2>
                <p className="text-xs text-slate-500">
                  {overview?.safety_note ?? "Educational prompts to discuss with a qualified clinician."}
                </p>
              </div>
              {!showWomensTab ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowWomensTab(true);
                    selectTab("womens-health");
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <HeartPulse className="h-3.5 w-3.5 text-claro-rose" aria-hidden />
                  Show Women&rsquo;s Health (optional)
                </button>
              ) : null}
            </div>

            <div className="space-y-2.5">
              {(overview?.checklist ?? []).map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4",
                    item.tone === "attention"
                      ? "border-amber-200 bg-amber-50/60"
                      : item.tone === "success"
                        ? "border-emerald-200 bg-emerald-50/60"
                        : item.tone === "info"
                          ? "border-blue-200 bg-blue-50/60"
                          : "border-slate-200 bg-slate-50/60"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    {item.tone === "attention" ? (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                    )}
                    <div>
                      <p className="text-sm font-semibold text-claro-ink">{item.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{item.detail}</p>
                    </div>
                  </div>
                  <Link
                    href={item.href}
                    className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-claro-blue hover:bg-blue-50"
                  >
                    {item.cta}
                    <ArrowRight className="h-3 w-3" aria-hidden />
                  </Link>
                </div>
              ))}
            </div>
          </CareCard>

          {/* Recommended Education */}
          {overview?.recommended_education?.length ? (
            <CareCard className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-semibold text-claro-ink">
                  <Sparkles className="h-4 w-4 text-claro-blue" aria-hidden />
                  Recommended reading for you
                </h2>
                <button
                  type="button"
                  onClick={() => selectTab("education")}
                  className="text-xs font-semibold text-claro-blue hover:underline"
                >
                  Browse library ›
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {overview.recommended_education.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab("education")}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 text-left transition hover:border-claro-blue/50 hover:bg-white"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold capitalize text-claro-blue">
                      <BookOpen className="h-3 w-3" aria-hidden />
                      {item.content_type} · {item.reading_minutes} min
                    </span>
                    <p className="mt-1.5 text-sm font-semibold text-claro-ink">{item.title}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600">{item.summary}</p>
                  </button>
                ))}
              </div>
            </CareCard>
          ) : null}

          {/* Related Ecosystem Shortcuts */}
          <div className="grid gap-3 sm:grid-cols-3">
            <ShortcutCard href="/daily" icon={HeartPulse} title="Nutrition, Fitness & Mood" desc="Plans & mental wellness check-ins" />
            <ShortcutCard href="/documents" icon={ShieldCheck} title="Expanded Vault Types" desc="MRI, CT, bills & vaccine certificates" />
            <ShortcutCard href="/future" icon={Stethoscope} title="Ecosystem Status" desc="Live status of all 15 modules" />
          </div>
        </div>
      ) : null}

      {tab === "appointments" ? (
        <AppointmentsTab token={token} records={appointments} docs={docs} onRefresh={refresh} onBanner={setBanner} />
      ) : null}
      {tab === "vaccinations" ? (
        <VaccinationsTab
          token={token}
          records={vaccinations}
          childrenProfiles={childrenProfiles}
          docs={docs}
          onRefresh={refresh}
          onBanner={setBanner}
        />
      ) : null}
      {tab === "insurance" ? (
        <InsuranceTab token={token} records={insurance} docs={docs} onRefresh={refresh} onBanner={setBanner} />
      ) : null}
      {tab === "second-opinion" ? (
        <SecondOpinionTab token={token} records={secondOpinions} docs={docs} onRefresh={refresh} onBanner={setBanner} />
      ) : null}
      {tab === "womens-health" ? (
        <WomensHealthTab token={token} records={womensHealth} onRefresh={refresh} onBanner={setBanner} />
      ) : null}
      {tab === "education" ? (
        <EducationTab token={token} items={education} onRefresh={refresh} onBanner={setBanner} />
      ) : null}
      {tab === "integrations" ? (
        <IntegrationsTab
          token={token}
          wearableStrategy={wearableStrategy}
          wearableSummaries={wearableSummaries}
          boundaries={boundaries}
          partnerConnections={partnerConnections}
          auditEvents={auditEvents}
          onRefresh={refresh}
          onBanner={setBanner}
        />
      ) : null}
    </div>
  );
}

function QuickTile({
  icon: Icon,
  tone,
  label,
  value,
  onClick
}: {
  icon: typeof Syringe;
  tone: string;
  label: string;
  value: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-claro-blue/50"
    >
      <div>
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-semibold text-claro-ink">{value}</p>
      </div>
      <span className={cn("grid h-10 w-10 place-items-center rounded-xl", tone)}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
    </button>
  );
}

function ShortcutCard({
  href,
  icon: Icon,
  title,
  desc
}: {
  href: string;
  icon: typeof Syringe;
  title: string;
  desc: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-claro-blue/50"
    >
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-50 text-claro-blue ring-1 ring-slate-200/70">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div>
        <p className="text-sm font-semibold text-claro-ink">{title}</p>
        <p className="mt-0.5 text-xs text-slate-500">{desc}</p>
      </div>
    </Link>
  );
}

export default function CarePage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <LoadingState title="Loading Care Center" />
        </div>
      }
    >
      <CareCenterContent />
    </Suspense>
  );
}
