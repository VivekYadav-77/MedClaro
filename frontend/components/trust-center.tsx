import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Database,
  Eye,
  FileText,
  HeartPulse,
  KeyRound,
  Languages,
  LockKeyhole,
  PhoneCall,
  Pill,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  UserCog,
  Users,
  XCircle
} from "lucide-react";
import { DisclaimerNavActions } from "@/components/disclaimer-nav-actions";
import { cn } from "@/lib/ui";

export type TrustTab = "disclaimer" | "privacy";

const EMERGENCY_SIGNS = [
  "Chest pain, pressure, or tightness",
  "Trouble breathing or sudden shortness of breath",
  "Sudden weakness, numbness, slurred speech, or confusion",
  "Severe allergic reaction, hives with dizziness, or throat/lip swelling",
  "Heavy or uncontrolled bleeding",
  "Fainting, seizures, or unresponsiveness",
  "Thoughts of self-harm or harm to others"
];

const EMERGENCY_NUMBERS = [
  { region: "India", number: "112 / 108" },
  { region: "US & Canada", number: "911" },
  { region: "UK", number: "999" },
  { region: "Europe", number: "112" }
];

const WHAT_MEDCLARO_DOES = [
  "Explains lab reports, biomarkers, and medical terms in plain language",
  "Organizes prescriptions, schedules, allergies, and medical records in one vault",
  "Flags possible allergy matches, expired prescriptions, and duplicate ingredients to discuss with a clinician",
  "Tracks health trends, daily check-ins, and ongoing vs. past symptom notes",
  "Prepares doctor-ready visit summaries and thoughtful questions for appointments",
  "Supports permission-controlled family care, multilingual views, and read-aloud accessibility"
];

const WHAT_MEDCLARO_NEVER_DOES = [
  "Diagnose a disease, condition, or medical emergency",
  "Prescribe medicines, start or stop treatment, or change a dosage",
  "Replace a licensed doctor, specialist, pharmacist, or emergency responder",
  "Guarantee error-free extraction from blurry, handwritten, or incomplete uploads",
  "Provide real-time emergency monitoring or dispatch urgent care",
  "Share your private health data with family or others without your explicit permission"
];

const MODULE_NOTES = [
  {
    title: "Lab Report Insights",
    href: "/reports",
    cta: "Open Report Insights",
    icon: FileText,
    tone: "bg-blue-50 text-claro-blue",
    body: "Reference ranges vary by laboratory, equipment, age, sex, and pregnancy status. Always compare AI explanations against your original lab report and review abnormal or unexpected values with a qualified physician."
  },
  {
    title: "Prescription & Medicine Intelligence",
    href: "/prescriptions",
    cta: "Open Medicines",
    icon: Pill,
    tone: "bg-emerald-50 text-claro-mint",
    body: "Allergy guards, expiry alerts, and conflict notes are educational safety prompts only. Never stop, skip, substitute, or adjust a prescribed medicine without consulting your prescribing doctor or pharmacist."
  },
  {
    title: "AI Health Assistant & Health Memory",
    href: "/hub",
    cta: "Open Health Hub",
    icon: Bot,
    tone: "bg-indigo-50 text-indigo-600",
    body: "Answers are generated using the documents and profile details saved in your workspace. Missing, outdated, or inaccurate inputs limit accuracy, and AI responses can occasionally miss context or contain errors."
  },
  {
    title: "Timeline, Trends & Daily Health",
    href: "/trends",
    cta: "Open Timeline & Trends",
    icon: Activity,
    tone: "bg-amber-50 text-amber-700",
    body: "Health scores, trend indicators, and mismatch flags highlight patterns worth discussing with your care team. They are informational summaries — not clinical severity ratings, risk scores, or prognoses."
  },
  {
    title: "Family Care & Emergency QR Cards",
    href: "/family",
    cta: "Open Family Care",
    icon: Users,
    tone: "bg-rose-50 text-claro-rose",
    body: "Shared views and scannable emergency cards reflect only what you explicitly share and save in MedClaro. Owners control access levels and expiry. Emergency QR cards do not replace official medical IDs or hospital records."
  },
  {
    title: "Multilingual & Voice Read-Aloud",
    href: "/accessibility",
    cta: "Open Access & Language",
    icon: Languages,
    tone: "bg-teal-50 text-teal-700",
    body: "Translations and browser read-aloud tools are designed to improve accessibility for seniors and multilingual families. Always verify exact medicine names, dosages, units, and instructions against the original prescription or report."
  }
];

const USER_RESPONSIBILITIES = [
  {
    title: "Verify original records",
    body: "Double-check extracted dates, lab numbers, units, medicine strengths, and dosing instructions against the original PDF or printed document."
  },
  {
    title: "Share complete context with clinicians",
    body: "Always inform your doctor or pharmacist of every prescription, over-the-counter medicine, herbal product, supplement, allergy, and condition."
  },
  {
    title: "Don't delay urgent care",
    body: "Never ignore professional medical advice or delay seeking emergency care because an explanation, score, or chat response appears reassuring."
  },
  {
    title: "Keep your profile up to date",
    body: "Because allergy guards and personalized notes depend on your Personal Health Profile, update allergies, conditions, and emergency contacts whenever they change."
  }
];

const PRIVACY_PILLARS = [
  {
    title: "Owner-scoped records",
    body: "Every document, lab report, prescription, and daily note is tied strictly to your account.",
    icon: LockKeyhole,
    tone: "bg-blue-50 text-claro-blue"
  },
  {
    title: "Explicit consent first",
    body: "Your Personal Health Profile asks for clear consent before storing context used in AI explanations.",
    icon: ShieldCheck,
    tone: "bg-emerald-50 text-claro-mint"
  },
  {
    title: "Visible sharing controls",
    body: "Family access shows exact permissions, optional expiry, and an audit trail of views and changes.",
    icon: Eye,
    tone: "bg-indigo-50 text-indigo-600"
  },
  {
    title: "Full control & deletion",
    body: "Update your info, pause sharing, or permanently delete your entire account whenever you choose.",
    icon: Trash2,
    tone: "bg-rose-50 text-claro-rose"
  }
];

const DATA_CATEGORIES = [
  {
    title: "Account & identity",
    items: "Name, username, email address, optional phone number, short bio, timezone, profile photo, and sign-in timestamps."
  },
  {
    title: "Personal health profile",
    items: "Age, gender, height, weight, blood group, occupation, lifestyle notes, allergies, known conditions, family history, emergency contacts, and consent status."
  },
  {
    title: "Medical vault & clinical records",
    items: "Uploaded PDFs, images, scans, lab reports, prescriptions, extracted biomarkers, medication schedules, warnings, and trend insights."
  },
  {
    title: "Daily health & AI conversations",
    items: "Symptom logs, journal entries, lifestyle plans, doctor summaries, and questions you ask the AI Health Assistant."
  },
  {
    title: "Care Center & preventive records",
    items: "Vaccinations, doctor appointments, insurance policy metadata, second-opinion packets, optional women's health entries, child growth profiles, wearable daily summaries, and partner consent records."
  },
  {
    title: "Sharing & accessibility settings",
    items: "Family care memberships, permission grants, invitation records, emergency QR cards, access history logs, language, text size, contrast, and voice preferences."
  }
];

const PRIVACY_CONTROLS = [
  {
    title: "Account & permanent deletion",
    description: "Edit your name, photo, email, password, or permanently delete your account and associated records.",
    href: "/account",
    cta: "Open Account Settings",
    icon: UserCog
  },
  {
    title: "Health profile & consent",
    description: "Review or update allergies, conditions, emergency contacts, and profile storage consent.",
    href: "/profile",
    cta: "Open Health Profile",
    icon: HeartPulse
  },
  {
    title: "Family sharing & access log",
    description: "Switch access levels (Full health, Basic care, Emergency, Paused), set expiry, or inspect access history.",
    href: "/family",
    cta: "Open Family Care",
    icon: Users
  },
  {
    title: "Medical document vault",
    description: "Preview, download, or remove uploaded lab reports, prescriptions, and personal files.",
    href: "/documents",
    cta: "Open Medical Vault",
    icon: FileText
  }
];

const DISCLAIMER_JUMPS = [
  { href: "#emergency", label: "Emergency care" },
  { href: "#scope", label: "What MedClaro does" },
  { href: "#modules", label: "By module" },
  { href: "#accuracy", label: "AI & accuracy" },
  { href: "#responsibilities", label: "Your role" }
];

const PRIVACY_JUMPS = [
  { href: "#pillars", label: "Core principles" },
  { href: "#collected", label: "What we store" },
  { href: "#usage", label: "How it's used" },
  { href: "#sharing", label: "Sharing & QR" },
  { href: "#security", label: "Security" },
  { href: "#rights", label: "Your controls" }
];

export function TrustCenter({ activeTab }: { activeTab: TrustTab }) {
  const isPrivacy = activeTab === "privacy";
  const jumpLinks = isPrivacy ? PRIVACY_JUMPS : DISCLAIMER_JUMPS;

  return (
    <main className="min-h-screen bg-claro-background">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-claro-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link className="flex items-center gap-2.5" href="/">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-claro-blue text-white">
              <HeartPulse className="h-5 w-5" aria-hidden />
            </span>
            <span>
              <span className="block text-base font-semibold leading-tight text-claro-ink">
                MedClaro
              </span>
              <span className="block text-xs font-medium text-slate-500">
                Safety &amp; Privacy
              </span>
            </span>
          </Link>

          <DisclaimerNavActions />
        </div>
      </header>

      {/* Hero + Integrated Tabs */}
      <section className="border-b border-claro-border bg-white">
        <div className="mx-auto max-w-5xl px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-claro-mint ring-1 ring-emerald-200/80">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            {isPrivacy ? "Privacy & Your Data" : "Medical Disclaimer · Help & Safety"}
          </div>

          <h1 className="mt-4 max-w-3xl text-3xl font-semibold tracking-tight text-claro-ink sm:text-4xl">
            {isPrivacy
              ? "You stay in full control of your health records."
              : "Educational health intelligence — never a substitute for medical care."}
          </h1>

          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            {isPrivacy ? (
              <>
                MedClaro is built around <strong className="font-semibold text-claro-ink">owner-scoped privacy, explicit consent, and transparent sharing</strong>. Your profile, vault documents, family care permissions, and emergency cards always show who can see what and for how long.
              </>
            ) : (
              <>
                MedClaro helps you <strong className="font-semibold text-claro-ink">understand, organize, track, remember, and prepare</strong> before speaking with a qualified healthcare professional. It does not diagnose, treat, prescribe, or replace advice from a doctor, pharmacist, or emergency service.
              </>
            )}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-500">
            <span>Applies to all MedClaro modules &amp; AI features</span>
            <span aria-hidden>·</span>
            <span>Last updated: December 2026</span>
          </div>

          {/* Unified Tabs: Medical Disclaimer + Privacy & Data */}
          <nav
            aria-label="Safety and privacy pages"
            className="mt-7 flex gap-6 overflow-x-auto border-b border-transparent"
          >
            <Link
              href="/medical-disclaimer"
              aria-current={!isPrivacy ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 border-b-2 pb-3.5 text-sm font-semibold transition",
                !isPrivacy
                  ? "border-claro-blue text-claro-blue"
                  : "border-transparent text-slate-500 hover:text-claro-ink"
              )}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden />
              Medical Disclaimer
            </Link>
            <Link
              href="/privacy"
              aria-current={isPrivacy ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 border-b-2 pb-3.5 text-sm font-semibold transition",
                isPrivacy
                  ? "border-claro-blue text-claro-blue"
                  : "border-transparent text-slate-500 hover:text-claro-ink"
              )}
            >
              <LockKeyhole className="h-4 w-4" aria-hidden />
              Privacy &amp; Data
            </Link>
          </nav>
        </div>
      </section>

      {/* Jump Chips */}
      <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6 lg:px-8">
        <nav aria-label="Page sections" className="flex flex-wrap gap-2">
          {jumpLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-blue-200 hover:bg-blue-50 hover:text-claro-blue"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 pb-12 sm:px-6 sm:py-8 lg:px-8">
        {isPrivacy ? <PrivacyContent /> : <DisclaimerContent />}

        {/* Unified Footer */}
        <footer className="flex flex-col items-start justify-between gap-4 border-t border-slate-200 pt-6 text-sm text-slate-600 sm:flex-row sm:items-center">
          <p className="max-w-xl text-xs leading-5 text-slate-500">
            MedClaro is designed to complement — never replace — qualified healthcare professionals. Your records remain private and permission-controlled.
          </p>
          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
            <Link
              href="/medical-disclaimer"
              className={cn(
                !isPrivacy ? "text-claro-blue" : "text-slate-700 hover:text-claro-blue"
              )}
            >
              Medical Disclaimer
            </Link>
            <Link
              href="/privacy"
              className={cn(
                isPrivacy ? "text-claro-blue" : "text-slate-700 hover:text-claro-blue"
              )}
            >
              Privacy &amp; Data
            </Link>
            <Link href="/profile" className="text-slate-700 hover:text-claro-blue">
              Health Profile
            </Link>
            <Link href="/" className="text-slate-700 hover:text-claro-blue">
              MedClaro Home
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}

function DisclaimerContent() {
  return (
    <>
      {/* Emergency Care Callout */}
      <section
        id="emergency"
        className="scroll-mt-24 rounded-3xl border border-rose-200 bg-rose-50/75 p-6 shadow-sm sm:p-7"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-600 text-white">
            <PhoneCall className="h-5 w-5" aria-hidden />
          </span>
          <div className="flex-1">
            <h2 className="text-lg font-semibold text-rose-950">
              Experiencing an emergency? Seek care immediately.
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-rose-900/90">
              Do <strong>not</strong> use MedClaro to evaluate urgent or life-threatening symptoms. Call your local emergency service or go to the nearest hospital right away if you or someone else experiences:
            </p>

            <ul className="mt-4 grid gap-2 text-sm text-rose-950 sm:grid-cols-2">
              {EMERGENCY_SIGNS.map((sign) => (
                <li key={sign} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                  <span>{sign}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex flex-wrap gap-2">
              {EMERGENCY_NUMBERS.map((item) => (
                <span
                  key={item.region}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-900"
                >
                  <span className="text-rose-500">{item.region}:</span>
                  <span>{item.number}</span>
                </span>
              ))}
              <span className="inline-flex items-center rounded-xl border border-rose-200/70 bg-rose-100/60 px-3 py-1.5 text-xs font-medium text-rose-900">
                Or your local emergency number
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Scope Comparison */}
      <section id="scope" className="scroll-mt-24 grid gap-5 md:grid-cols-2">
        <div className="rounded-3xl border border-emerald-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-claro-mint">
              <CheckCircle2 className="h-5 w-5" aria-hidden />
            </span>
            <h2 className="text-base font-semibold text-claro-ink">
              What MedClaro helps with
            </h2>
          </div>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
            {WHAT_MEDCLARO_DOES.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-3xl border border-rose-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-rose-50 text-claro-rose">
              <ShieldAlert className="h-5 w-5" aria-hidden />
            </span>
            <h2 className="text-base font-semibold text-claro-ink">
              What MedClaro never does
            </h2>
          </div>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
            {WHAT_MEDCLARO_NEVER_DOES.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <XCircle className="mt-1 h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Module-Specific Guidance */}
      <section id="modules" className="scroll-mt-24">
        <div className="mb-4">
          <h2 className="text-xl font-semibold text-claro-ink">
            Safety notes across MedClaro modules
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Each module explains its own limits so you always know how to use its insights responsibly.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULE_NOTES.map((mod) => (
            <article
              key={mod.title}
              className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", mod.tone)}>
                  <mod.icon className="h-4 w-4" aria-hidden />
                </span>
                <h3 className="text-sm font-semibold text-claro-ink">{mod.title}</h3>
              </div>
              <p className="mt-3 flex-1 text-sm leading-6 text-slate-600">{mod.body}</p>
              <Link
                href={mod.href}
                className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-claro-blue hover:underline"
              >
                {mod.cta}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* AI Transparency */}
      <section
        id="accuracy"
        className="scroll-mt-24 rounded-3xl border border-blue-200/80 bg-blue-50/55 p-6 shadow-sm sm:p-7"
      >
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-claro-blue text-white">
            <Stethoscope className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-lg font-semibold text-claro-ink">
              No doctor-patient relationship &amp; AI limitations
            </h2>
            <div className="mt-2.5 space-y-3 text-sm leading-6 text-slate-700">
              <p>
                Using MedClaro — including uploading documents, viewing summaries, generating doctor visit briefs, or chatting with the AI Health Assistant — does <strong>not</strong> establish a doctor-patient or pharmacist-patient relationship.
              </p>
              <p>
                AI-generated summaries rely on automated document reading and your saved Personal Health Profile. Poor scan quality, handwriting, partial pages, missing history, or evolving clinical guidelines can cause incomplete or inaccurate outputs. Always treat MedClaro insights as a starting point for a conversation with a licensed clinician — never as the final medical answer.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* User Responsibilities */}
      <section
        id="responsibilities"
        className="scroll-mt-24 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7"
      >
        <div className="flex items-center gap-2.5">
          <LockKeyhole className="h-5 w-5 text-claro-mint" aria-hidden />
          <h2 className="text-lg font-semibold text-claro-ink">
            Your role in safe use
          </h2>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {USER_RESPONSIBILITIES.map((item) => (
            <div key={item.title} className="rounded-2xl border border-slate-100 bg-slate-50/75 p-4">
              <h3 className="text-sm font-semibold text-claro-ink">{item.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-slate-600">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Cross-link to Privacy tab */}
      <Link
        href="/privacy"
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-claro-blue/50"
      >
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-claro-mint">
            <LockKeyhole className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-claro-ink">Want to see how your data is protected?</p>
            <p className="text-xs text-slate-500">Read Privacy &amp; Data for storage, sharing, AI processing, and deletion details.</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue">
          Open Privacy &amp; Data
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </Link>
    </>
  );
}

function PrivacyContent() {
  return (
    <>
      {/* 4 Core Privacy Pillars */}
      <section id="pillars" className="scroll-mt-24 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PRIVACY_PILLARS.map((pillar) => (
          <div
            key={pillar.title}
            className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
          >
            <span className={cn("grid h-9 w-9 place-items-center rounded-xl", pillar.tone)}>
              <pillar.icon className="h-4 w-4" aria-hidden />
            </span>
            <h2 className="mt-3 text-sm font-semibold text-claro-ink">{pillar.title}</h2>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">{pillar.body}</p>
          </div>
        ))}
      </section>

      {/* What We Store */}
      <section
        id="collected"
        className="scroll-mt-24 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7"
      >
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-claro-blue" aria-hidden />
          <h2 className="text-lg font-semibold text-claro-ink">
            What information MedClaro stores
          </h2>
        </div>
        <p className="mt-1.5 text-sm text-slate-600">
          We only store information you provide or generate inside your workspace.
        </p>

        <div className="mt-5 divide-y divide-slate-100">
          {DATA_CATEGORIES.map((category) => (
            <div key={category.title} className="grid gap-1.5 py-3.5 sm:grid-cols-[220px_1fr] sm:gap-4">
              <h3 className="text-sm font-semibold text-claro-ink">{category.title}</h3>
              <p className="text-sm leading-6 text-slate-600">{category.items}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How Data Is Used */}
      <section id="usage" className="scroll-mt-24 grid gap-5 md:grid-cols-2">
        <div className="rounded-3xl border border-emerald-200/80 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-claro-mint" aria-hidden />
            <h2 className="text-base font-semibold text-claro-ink">
              How your data is used
            </h2>
          </div>
          <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
            {[
              "Personalize lab report explanations and prescription allergy/conflict checks using your saved profile",
              "Power the AI Health Assistant, trend insights, and doctor-ready summaries when you request them",
              "Display shared views only to family members or caregivers you explicitly approve",
              "Keep audit trails for document access, profile updates, and family permission changes"
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-3xl border border-blue-200/80 bg-blue-50/55 p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <Bot className="h-5 w-5 text-claro-blue" aria-hidden />
            <h2 className="text-base font-semibold text-claro-ink">
              AI processing &amp; boundaries
            </h2>
          </div>
          <div className="mt-4 space-y-3 text-sm leading-6 text-slate-700">
            <p>
              When you trigger report analysis, prescription review, doctor summaries, or assistant chat, only the relevant context for that request is sent to the configured AI model (Google Gemini).
            </p>
            <p>
              In Family Care, AI responses strictly respect your active permission boundary — hidden sections are never shared or guessed.
            </p>
            <p>
              We do <strong>not</strong> sell your health information or use your private records for third-party advertising.
            </p>
          </div>
        </div>
      </section>

      {/* Sharing & Emergency QR */}
      <section
        id="sharing"
        className="scroll-mt-24 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7"
      >
        <div className="flex items-center gap-2.5">
          <Users className="h-5 w-5 text-claro-blue" aria-hidden />
          <h2 className="text-lg font-semibold text-claro-ink">
            Family sharing &amp; Emergency QR cards
          </h2>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-100 bg-slate-50/75 p-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-600" aria-hidden />
              <h3 className="text-sm font-semibold text-claro-ink">Family Care permissions</h3>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Your records stay private by default. When you invite someone, you pick an access level (<strong>Full health</strong>, <strong>Basic care</strong>, <strong>Emergency only</strong>, or <strong>Paused</strong>), customize individual areas, set an optional duration, and can pause or remove access instantly. Every view and permission change is recorded in your Access History.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-100 bg-slate-50/75 p-4">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-claro-rose" aria-hidden />
              <h3 className="text-sm font-semibold text-claro-ink">Emergency QR cards</h3>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Emergency cards are intentionally link-accessible without sign-in so first responders can scan them quickly. They expose <strong>only</strong> critical details — blood group, allergies, active medicines, emergency contacts, plus any insurance policy or doctor contact you <strong>explicitly opt in</strong> — expire automatically, and can be revoked anytime.
            </p>
          </div>
        </div>
      </section>

      {/* Security Safeguards */}
      <section
        id="security"
        className="scroll-mt-24 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-7"
      >
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-claro-mint" aria-hidden />
          <h2 className="text-lg font-semibold text-claro-ink">
            How we protect your workspace
          </h2>
        </div>

        <ul className="mt-4 grid gap-3 text-sm leading-6 text-slate-700 sm:grid-cols-2">
          {[
            "Passwords are stored securely using Django's password hashing — never in plain text.",
            "Changing your password rotates your API session token, signing out other active devices.",
            "Email changes and permanent account deletion require verifying your current password.",
            "Uploaded files and avatars are validated by file extension, content type, size limits, and image signatures.",
            "Avatars use unique unguessable UUID URLs and old image files are deleted when replaced or removed.",
            "Profile updates, document access, and family permission changes include owner-scoped audit events."
          ].map((item) => (
            <li key={item} className="flex items-start gap-2.5 rounded-xl bg-slate-50/70 p-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Direct User Controls */}
      <section id="rights" className="scroll-mt-24">
        <div className="mb-4">
          <h2 className="text-xl font-semibold text-claro-ink">
            Manage your privacy &amp; data directly
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Every privacy control is built right into your workspace — no email tickets required.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {PRIVACY_CONTROLS.map((ctrl) => (
            <Link
              key={ctrl.title}
              href={ctrl.href}
              className="group flex items-start justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-claro-blue/50"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-50 text-claro-blue ring-1 ring-slate-200/70">
                  <ctrl.icon className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-claro-ink group-hover:text-claro-blue">
                    {ctrl.title}
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-slate-600">{ctrl.description}</p>
                  <span className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-claro-blue">
                    {ctrl.cta}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Cross-link back to Medical Disclaimer */}
      <Link
        href="/medical-disclaimer"
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:border-claro-blue/50"
      >
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-claro-blue">
            <ShieldCheck className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-claro-ink">Looking for medical safety boundaries?</p>
            <p className="text-xs text-slate-500">Read the Medical Disclaimer for emergency signs, AI limits, and module safety notes.</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-claro-blue">
          Open Medical Disclaimer
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </Link>
    </>
  );
}
