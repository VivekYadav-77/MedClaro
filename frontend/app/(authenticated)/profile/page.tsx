"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  HeartPulse,
  Phone,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCog,
  UserRound,
  Users
} from "lucide-react";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { ApiError, profilesApi } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type Allergy = {
  name: string;
  reaction: string;
  severity: string;
  notes: string;
};

type KnownCondition = {
  name: string;
  diagnosed_year: string;
  status: string;
  notes: string;
};

type FamilyHistoryItem = {
  relation: string;
  condition: string;
  notes: string;
};

type EmergencyContact = {
  name: string;
  relation: string;
  phone: string;
  email: string;
  is_primary: boolean;
};

type ProfilePayload = {
  id?: number;
  age: number | "";
  gender: string;
  height_cm: string;
  weight_kg: string;
  blood_group: string;
  occupation: string;
  smoking: string;
  alcohol: string;
  exercise: string;
  sleep_hours: string;
  pregnancy_status: string;
  preferred_language: string;
  food_preference: string;
  location: string;
  privacy_consent: boolean;
  allergies: Allergy[];
  known_conditions: KnownCondition[];
  family_history: FamilyHistoryItem[];
  emergency_contacts: EmergencyContact[];
};

type ProfileResponse = Omit<ProfilePayload, "known_conditions"> & {
  completion_percentage?: number;
  known_conditions: Array<Omit<KnownCondition, "diagnosed_year"> & { diagnosed_year: number | null }>;
};

type ProfileTab = "about" | "lifestyle" | "medical" | "privacy";

const initialProfile: ProfilePayload = {
  age: "",
  gender: "",
  height_cm: "",
  weight_kg: "",
  blood_group: "",
  occupation: "",
  smoking: "prefer_not_to_say",
  alcohol: "prefer_not_to_say",
  exercise: "",
  sleep_hours: "",
  pregnancy_status: "",
  preferred_language: "English",
  food_preference: "",
  location: "",
  privacy_consent: false,
  allergies: [],
  known_conditions: [],
  family_history: [],
  emergency_contacts: []
};

const FREQUENCY_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "former", label: "Former" },
  { value: "occasional", label: "Occasional" },
  { value: "regular", label: "Regular" },
  { value: "prefer_not_to_say", label: "Prefer not to say" }
];

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"];

const FOOD_OPTIONS = [
  { value: "vegetarian", label: "Vegetarian" },
  { value: "non_vegetarian", label: "Non-vegetarian" },
  { value: "vegan", label: "Vegan" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "other", label: "Other" }
];

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

export default function ProfilePage() {
  const router = useRouter();
  const { token, isReady, isSignedIn } = useSession();

  const [profile, setProfile] = useState<ProfilePayload>(initialProfile);
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [activeTab, setActiveTab] = useState<ProfileTab>("about");
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "saved" | "error">("loading");
  const [message, setMessage] = useState("");

  const completion = useMemo(() => calculateCompletion(profile), [profile]);
  const bmiInfo = useMemo(() => computeBmi(profile.height_cm, profile.weight_kg), [profile.height_cm, profile.weight_kg]);
  const isDirty = useMemo(
    () => savedSnapshot !== "" && JSON.stringify(profile) !== savedSnapshot,
    [profile, savedSnapshot]
  );

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn) {
      setStatus("idle");
      return;
    }

    let isMounted = true;
    setStatus("loading");
    profilesApi
      .current<ProfileResponse | null>(token)
      .then((data) => {
        if (!isMounted) return;
        const mapped = data ? mapProfileResponse(data) : initialProfile;
        setProfile(mapped);
        setSavedSnapshot(JSON.stringify(mapped));
        setStatus("idle");
      })
      .catch(() => {
        if (!isMounted) return;
        setSavedSnapshot(JSON.stringify(initialProfile));
        setStatus("error");
        setMessage("Could not load your saved profile. You can still review and save again.");
      });

    return () => {
      isMounted = false;
    };
  }, [isReady, isSignedIn, token]);

  function update<K extends keyof ProfilePayload>(key: K, value: ProfilePayload[K]) {
    setProfile((current) => ({ ...current, [key]: value }));
    if (status === "saved") {
      setStatus("idle");
      setMessage("");
    }
  }

  async function saveProfile(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const validation = validateProfile(profile);
    if (validation) {
      setStatus("error");
      setMessage(validation.message);
      if (validation.tab) setActiveTab(validation.tab);
      return;
    }

    setStatus("saving");
    setMessage("");

    try {
      const payload = toApiPayload(profile);
      const saved = profile.id
        ? await profilesApi.update<ProfileResponse>(profile.id, payload, token)
        : await profilesApi.create<ProfileResponse>(payload, token);
      const mapped = mapProfileResponse(saved);
      setProfile(mapped);
      setSavedSnapshot(JSON.stringify(mapped));
      setStatus("saved");
      setMessage("Profile saved.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        try {
          const existing = await profilesApi.current<ProfileResponse | null>(token);
          if (existing) {
            const saved = await profilesApi.update<ProfileResponse>(
              existing.id ?? profile.id ?? 0,
              toApiPayload({ ...profile, id: existing.id }),
              token
            );
            const mapped = mapProfileResponse(saved);
            setProfile(mapped);
            setSavedSnapshot(JSON.stringify(mapped));
            setStatus("saved");
            setMessage("Profile updated.");
            return;
          }
        } catch {
          // Fall through to user-facing message below.
        }
      }
      setStatus("error");
      let errorMessage = "Could not save your profile. Check your entries and try again.";
      if (error instanceof ApiError && error.details && typeof error.details === "object") {
        const details = error.details as Record<string, string[]>;
        const firstErrorKey = Object.keys(details)[0];
        if (firstErrorKey && Array.isArray(details[firstErrorKey]) && details[firstErrorKey].length > 0) {
          errorMessage = details[firstErrorKey][0];
        }
      }
      setMessage(errorMessage);
    }
  }

  if (!isReady || status === "loading") {
    return (
      <div className="p-6">
        <LoadingState title="Loading your health profile" />
      </div>
    );
  }

  if (!isSignedIn) {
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

  const activeAllergies = profile.allergies.filter((a) => a.name.trim());
  const medicalCount =
    activeAllergies.length +
    profile.known_conditions.filter((c) => c.name.trim()).length +
    profile.family_history.filter((f) => f.condition.trim()).length;

  return (
    <form className="mx-auto max-w-4xl px-4 py-8 pb-28 sm:px-6 lg:px-8" onSubmit={saveProfile}>
      {/* Warm Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Personal Health Profile</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            Your health memory
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Save allergies, conditions, and preferences once so every lab report and prescription check stays personalized to you.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/account"
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
          >
            <UserCog className="h-4 w-4 text-claro-blue" aria-hidden />
            Account settings
          </Link>
          <button
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
            type="submit"
            disabled={status === "saving"}
          >
            {status === "saving" ? "Saving..." : isDirty ? "Save changes" : "Save profile"}
          </button>
        </div>
      </div>

      {/* Calm Status Feedback */}
      {message ? (
        <div
          className={cn(
            "mt-5 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm",
            status === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {status === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
          )}
          <span>{message}</span>
        </div>
      ) : null}

      {/* Hero Snapshot Card */}
      <section className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <CompletionRing value={completion} />
            <div>
              <p className="text-lg font-semibold text-claro-ink">
                {completion === 100
                  ? "Profile complete"
                  : completion >= 60
                    ? "Almost complete"
                    : "Let's fill in the essentials"}
              </p>
              <p className="mt-0.5 text-sm text-slate-600">
                {profile.privacy_consent
                  ? "Consent active · Used privately for AI explanations"
                  : "Privacy consent needed before saving"}
              </p>
            </div>
          </div>

          {completion >= 80 && profile.privacy_consent ? (
            <button
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-blue-50 px-4 text-sm font-semibold text-claro-blue transition hover:bg-blue-100"
              type="button"
              onClick={() => router.push("/hub")}
            >
              Open Health Hub
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          ) : null}
        </div>

        {/* Quick At-a-Glance Chips */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4 text-xs font-medium text-slate-700">
          {profile.age !== "" ? <SnapshotChip label={`${profile.age} yrs`} /> : null}
          {profile.gender ? <SnapshotChip label={formatLabel(profile.gender)} /> : null}
          {profile.blood_group ? <SnapshotChip label={`Blood ${profile.blood_group}`} /> : null}
          {bmiInfo ? <SnapshotChip label={`BMI ${bmiInfo.value} (${bmiInfo.note})`} /> : null}
          {profile.food_preference ? <SnapshotChip label={formatLabel(profile.food_preference)} /> : null}
          <SnapshotChip label={`${activeAllergies.length} allerg${activeAllergies.length === 1 ? "y" : "ies"}`} />
          <SnapshotChip label={`${profile.emergency_contacts.filter((c) => c.name.trim()).length} emergency contact(s)`} />
        </div>

        {activeAllergies.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" aria-hidden />
            <span>
              <strong>Allergy guard active:</strong> {activeAllergies.map((a) => a.name).join(", ")} — automatically cross-checked on every prescription.
            </span>
          </div>
        ) : null}
      </section>

      {/* Airy 4-Tab Bar (Direct Access — No Rigid 8-Step Wizard!) */}
      <nav className="mt-7 flex gap-6 overflow-x-auto border-b border-slate-200 px-1" aria-label="Profile sections">
        {(
          [
            { key: "about", label: "About Me" },
            { key: "lifestyle", label: "Lifestyle" },
            { key: "medical", label: `Medical History (${medicalCount})` },
            { key: "privacy", label: "Emergency & Privacy" }
          ] as Array<{ key: ProfileTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "shrink-0 border-b-2 pb-3 text-sm font-semibold transition",
              activeTab === tab.key
                ? "border-claro-blue text-claro-blue"
                : "border-transparent text-slate-500 hover:text-claro-ink"
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Section Content */}
      <div className="mt-6 space-y-5">
        {/* TAB 1: ABOUT ME */}
        {activeTab === "about" ? (
          <div className="space-y-5">
            <SectionCard icon={<UserRound className="h-4 w-4 text-claro-blue" aria-hidden />} title="Basic details" subtitle="Optional body measurements help put lab values in context.">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Age">
                  <input
                    className={inputClass}
                    max={130}
                    min={0}
                    placeholder="e.g. 34"
                    type="number"
                    value={profile.age}
                    onChange={(e) => update("age", e.target.value === "" ? "" : Number(e.target.value))}
                  />
                </Field>
                <Field label="Gender">
                  <select className={inputClass} value={profile.gender} onChange={(e) => update("gender", e.target.value)}>
                    <option value="">Select</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="non_binary">Non-binary</option>
                    <option value="other">Other</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </Field>
                <Field label="Blood group">
                  <select className={inputClass} value={profile.blood_group} onChange={(e) => update("blood_group", e.target.value)}>
                    <option value="">Select</option>
                    {BLOOD_GROUPS.map((group) => (
                      <option key={group} value={group}>
                        {group === "unknown" ? "Unknown" : group}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Height (cm)">
                  <input
                    className={inputClass}
                    placeholder="e.g. 175"
                    type="number"
                    value={profile.height_cm}
                    onChange={(e) => update("height_cm", e.target.value)}
                  />
                </Field>
                <Field label="Weight (kg)" hint={bmiInfo ? `Estimated BMI: ${bmiInfo.value} (${bmiInfo.note})` : undefined}>
                  <input
                    className={inputClass}
                    placeholder="e.g. 78"
                    type="number"
                    value={profile.weight_kg}
                    onChange={(e) => update("weight_kg", e.target.value)}
                  />
                </Field>
                <Field label="Occupation">
                  <input
                    className={inputClass}
                    placeholder="e.g. Software Engineer"
                    value={profile.occupation}
                    onChange={(e) => update("occupation", e.target.value)}
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard icon={<HeartPulse className="h-4 w-4 text-claro-mint" aria-hidden />} title="Preferences & location" subtitle="Used to tailor food suggestions and explanation language.">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Preferred language">
                  <input
                    className={inputClass}
                    placeholder="English"
                    value={profile.preferred_language}
                    onChange={(e) => update("preferred_language", e.target.value)}
                  />
                </Field>
                <Field label="Food preference">
                  <select className={inputClass} value={profile.food_preference} onChange={(e) => update("food_preference", e.target.value)}>
                    <option value="">Select</option>
                    {FOOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="City / Location">
                  <input
                    className={inputClass}
                    placeholder="e.g. Pune, India"
                    value={profile.location}
                    onChange={(e) => update("location", e.target.value)}
                  />
                </Field>
              </div>
            </SectionCard>
          </div>
        ) : null}

        {/* TAB 2: LIFESTYLE */}
        {activeTab === "lifestyle" ? (
          <SectionCard icon={<HeartPulse className="h-4 w-4 text-claro-blue" aria-hidden />} title="Daily lifestyle" subtitle="Helps personalize food, sleep, and activity guidance.">
            <div className="space-y-6">
              <div>
                <p className="mb-2.5 text-sm font-medium text-slate-700">Smoking</p>
                <div className="flex flex-wrap gap-2">
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <ChoicePill
                      key={opt.value}
                      label={opt.label}
                      active={profile.smoking === opt.value}
                      onClick={() => update("smoking", opt.value)}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2.5 text-sm font-medium text-slate-700">Alcohol</p>
                <div className="flex flex-wrap gap-2">
                  {FREQUENCY_OPTIONS.map((opt) => (
                    <ChoicePill
                      key={opt.value}
                      label={opt.label}
                      active={profile.alcohol === opt.value}
                      onClick={() => update("alcohol", opt.value)}
                    />
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Exercise routine">
                  <input
                    className={inputClass}
                    placeholder="e.g. Brisk walking 30 mins, 4 days/week"
                    value={profile.exercise}
                    onChange={(e) => update("exercise", e.target.value)}
                  />
                </Field>
                <Field label="Average sleep (hours/night)">
                  <input
                    className={inputClass}
                    max={24}
                    min={0}
                    step="0.5"
                    placeholder="e.g. 7"
                    type="number"
                    value={profile.sleep_hours}
                    onChange={(e) => update("sleep_hours", e.target.value)}
                  />
                </Field>
              </div>

              {profile.gender !== "male" ? (
                <Field label="Pregnancy status (optional)" hint="Leave blank if not applicable.">
                  <input
                    className={inputClass}
                    placeholder="e.g. Not pregnant"
                    value={profile.pregnancy_status}
                    onChange={(e) => update("pregnancy_status", e.target.value)}
                  />
                </Field>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {/* TAB 3: MEDICAL HISTORY */}
        {activeTab === "medical" ? (
          <div className="space-y-5">
            <EditableListCard
              icon={<ShieldAlert className="h-4 w-4 text-rose-600" aria-hidden />}
              title="Allergies"
              subtitle="Automatically checked against every prescription you upload."
              emptyText="No allergies recorded yet."
              addLabel="Add allergy"
              onAdd={() =>
                update("allergies", [...profile.allergies, { name: "", reaction: "", severity: "Moderate", notes: "" }])
              }
            >
              {profile.allergies.map((item, idx) => (
                <ItemBox
                  key={idx}
                  onRemove={() => update("allergies", profile.allergies.filter((_, i) => i !== idx))}
                >
                  <Field label="Allergy / Medicine">
                    <input
                      className={inputClass}
                      placeholder="e.g. Amoxicillin, Peanuts"
                      value={item.name}
                      onChange={(e) =>
                        update("allergies", updateRow(profile.allergies, idx, "name", e.target.value))
                      }
                    />
                  </Field>
                  <Field label="Severity">
                    <select
                      className={inputClass}
                      value={item.severity}
                      onChange={(e) =>
                        update("allergies", updateRow(profile.allergies, idx, "severity", e.target.value))
                      }
                    >
                      <option value="">Select</option>
                      <option value="Mild">Mild</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Severe">Severe</option>
                      {item.severity && !["Mild", "Moderate", "Severe"].includes(item.severity) ? (
                        <option value={item.severity}>{item.severity}</option>
                      ) : null}
                    </select>
                  </Field>
                  <Field label="Reaction">
                    <input
                      className={inputClass}
                      placeholder="e.g. Skin rash, hives"
                      value={item.reaction}
                      onChange={(e) =>
                        update("allergies", updateRow(profile.allergies, idx, "reaction", e.target.value))
                      }
                    />
                  </Field>
                  <Field label="Notes (optional)">
                    <input
                      className={inputClass}
                      placeholder="e.g. Avoid penicillin-class antibiotics"
                      value={item.notes}
                      onChange={(e) =>
                        update("allergies", updateRow(profile.allergies, idx, "notes", e.target.value))
                      }
                    />
                  </Field>
                </ItemBox>
              ))}
            </EditableListCard>

            <EditableListCard
              icon={<HeartPulse className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Known conditions"
              subtitle="Ongoing or past conditions help tailor lab and medicine explanations."
              emptyText="No known conditions added yet."
              addLabel="Add condition"
              onAdd={() =>
                update("known_conditions", [
                  ...profile.known_conditions,
                  { name: "", diagnosed_year: "", status: "Active", notes: "" }
                ])
              }
            >
              {profile.known_conditions.map((item, idx) => (
                <ItemBox
                  key={idx}
                  onRemove={() =>
                    update("known_conditions", profile.known_conditions.filter((_, i) => i !== idx))
                  }
                >
                  <Field label="Condition">
                    <input
                      className={inputClass}
                      placeholder="e.g. Prediabetes, Hypertension"
                      value={item.name}
                      onChange={(e) =>
                        update("known_conditions", updateRow(profile.known_conditions, idx, "name", e.target.value))
                      }
                    />
                  </Field>
                  <Field label="Status">
                    <select
                      className={inputClass}
                      value={item.status}
                      onChange={(e) =>
                        update("known_conditions", updateRow(profile.known_conditions, idx, "status", e.target.value))
                      }
                    >
                      <option value="">Select</option>
                      <option value="Active">Active</option>
                      <option value="Monitoring">Monitoring</option>
                      <option value="Managed">Managed</option>
                      <option value="Resolved">Resolved</option>
                      {item.status && !["Active", "Monitoring", "Managed", "Resolved"].includes(item.status) ? (
                        <option value={item.status}>{item.status}</option>
                      ) : null}
                    </select>
                  </Field>
                  <Field label="Diagnosed year">
                    <input
                      className={inputClass}
                      inputMode="numeric"
                      placeholder="e.g. 2024"
                      value={item.diagnosed_year}
                      onChange={(e) =>
                        update(
                          "known_conditions",
                          updateRow(profile.known_conditions, idx, "diagnosed_year", e.target.value)
                        )
                      }
                    />
                  </Field>
                  <Field label="Notes (optional)">
                    <input
                      className={inputClass}
                      placeholder="e.g. Managing with diet and walking"
                      value={item.notes}
                      onChange={(e) =>
                        update("known_conditions", updateRow(profile.known_conditions, idx, "notes", e.target.value))
                      }
                    />
                  </Field>
                </ItemBox>
              ))}
            </EditableListCard>

            <EditableListCard
              icon={<Users className="h-4 w-4 text-teal-600" aria-hidden />}
              title="Family history"
              subtitle="Helps highlight relevant questions to ask your doctor."
              emptyText="No family history added yet."
              addLabel="Add history"
              onAdd={() =>
                update("family_history", [...profile.family_history, { relation: "", condition: "", notes: "" }])
              }
            >
              {profile.family_history.map((item, idx) => (
                <ItemBox
                  key={idx}
                  onRemove={() => update("family_history", profile.family_history.filter((_, i) => i !== idx))}
                >
                  <Field label="Relation">
                    <input
                      className={inputClass}
                      placeholder="e.g. Father, Mother"
                      value={item.relation}
                      onChange={(e) =>
                        update("family_history", updateRow(profile.family_history, idx, "relation", e.target.value))
                      }
                    />
                  </Field>
                  <Field label="Condition">
                    <input
                      className={inputClass}
                      placeholder="e.g. Type 2 Diabetes"
                      value={item.condition}
                      onChange={(e) =>
                        update("family_history", updateRow(profile.family_history, idx, "condition", e.target.value))
                      }
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="Notes (optional)">
                      <input
                        className={inputClass}
                        placeholder="e.g. Diagnosed at age 52"
                        value={item.notes}
                        onChange={(e) =>
                          update("family_history", updateRow(profile.family_history, idx, "notes", e.target.value))
                        }
                      />
                    </Field>
                  </div>
                </ItemBox>
              ))}
            </EditableListCard>
          </div>
        ) : null}

        {/* TAB 4: EMERGENCY & PRIVACY */}
        {activeTab === "privacy" ? (
          <div className="space-y-5">
            <EditableListCard
              icon={<Phone className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Emergency contacts"
              subtitle="Trusted people for future family care and emergency sharing."
              emptyText="No emergency contacts added yet."
              addLabel="Add contact"
              onAdd={() =>
                update("emergency_contacts", [
                  ...profile.emergency_contacts,
                  {
                    name: "",
                    relation: "",
                    phone: "",
                    email: "",
                    is_primary: profile.emergency_contacts.length === 0
                  }
                ])
              }
            >
              {profile.emergency_contacts.map((item, idx) => (
                <ItemBox
                  key={idx}
                  onRemove={() =>
                    update("emergency_contacts", profile.emergency_contacts.filter((_, i) => i !== idx))
                  }
                >
                  <Field label="Full name">
                    <input
                      className={inputClass}
                      placeholder="e.g. Priya Sharma"
                      value={item.name}
                      onChange={(e) =>
                        update("emergency_contacts", updateRow(profile.emergency_contacts, idx, "name", e.target.value))
                      }
                    />
                  </Field>
                  <Field label="Relation">
                    <input
                      className={inputClass}
                      placeholder="e.g. Spouse, Parent"
                      value={item.relation}
                      onChange={(e) =>
                        update(
                          "emergency_contacts",
                          updateRow(profile.emergency_contacts, idx, "relation", e.target.value)
                        )
                      }
                    />
                  </Field>
                  <Field label="Phone">
                    <input
                      className={inputClass}
                      placeholder="+91 98201 44567"
                      value={item.phone}
                      onChange={(e) =>
                        update(
                          "emergency_contacts",
                          updateRow(profile.emergency_contacts, idx, "phone", e.target.value)
                        )
                      }
                    />
                  </Field>
                  <Field label="Email (optional)">
                    <input
                      className={inputClass}
                      placeholder="name@example.com"
                      type="email"
                      value={item.email}
                      onChange={(e) =>
                        update(
                          "emergency_contacts",
                          updateRow(profile.emergency_contacts, idx, "email", e.target.value)
                        )
                      }
                    />
                  </Field>
                  <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700 sm:col-span-2">
                    <input
                      className="h-4 w-4 rounded border-slate-300 text-claro-blue"
                      type="checkbox"
                      checked={item.is_primary}
                      onChange={(e) =>
                        update(
                          "emergency_contacts",
                          updateRow(profile.emergency_contacts, idx, "is_primary", e.target.checked)
                        )
                      }
                    />
                    Primary emergency contact
                  </label>
                </ItemBox>
              ))}
            </EditableListCard>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-claro-mint" aria-hidden />
                <h2 className="text-base font-semibold text-claro-ink">Privacy &amp; consent</h2>
              </div>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Your profile stays private to your account. Shared access for family members or doctors is always separate and permission-controlled. MedClaro never diagnoses or replaces professional medical care.
              </p>

              <label
                className={cn(
                  "mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition",
                  profile.privacy_consent
                    ? "border-emerald-200 bg-emerald-50/70"
                    : "border-amber-200 bg-amber-50/60"
                )}
              >
                <input
                  className="mt-1 h-5 w-5 rounded border-slate-300 text-claro-blue"
                  checked={profile.privacy_consent}
                  type="checkbox"
                  onChange={(e) => update("privacy_consent", e.target.checked)}
                />
                <span className="text-sm">
                  <span className="block font-semibold text-claro-ink">
                    I consent to storing my Personal Health Profile.
                  </span>
                  <span className="mt-0.5 block leading-6 text-slate-600">
                    MedClaro can use these details as private context when explaining my reports and checking my prescriptions.
                  </span>
                </span>
              </label>
            </section>
          </div>
        ) : null}
      </div>

      {/* Calm Sticky Unsaved-Changes Bar */}
      {isDirty ? (
        <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 md:bottom-5">
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 shadow-xl backdrop-blur">
            <span className="text-sm font-medium text-slate-700">You have unsaved changes</span>
            <button
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
              type="submit"
              disabled={status === "saving"}
            >
              <Check className="h-4 w-4" aria-hidden />
              {status === "saving" ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

function CompletionRing({ value }: { value: number }) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(value, 100));
  const color = clamped === 100 ? "#059669" : clamped >= 60 ? "#1f6feb" : "#d97706";
  return (
    <div className="relative grid h-16 w-16 shrink-0 place-items-center" role="img" aria-label={`Profile ${value}% complete`}>
      <svg className="absolute inset-0 h-16 w-16 -rotate-90" viewBox="0 0 60 60">
        <circle cx="30" cy="30" fill="none" r={r} stroke="#edf2f7" strokeWidth="5" />
        <circle
          cx="30"
          cy="30"
          fill="none"
          r={r}
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
          strokeLinecap="round"
          strokeWidth="5"
        />
      </svg>
      <span className="text-sm font-bold text-claro-ink">{value}%</span>
    </div>
  );
}

function SnapshotChip({ label }: { label: string }) {
  return (
    <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
      {label}
    </span>
  );
}

function ChoicePill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-10 rounded-full px-4 text-sm font-medium transition",
        active
          ? "bg-claro-ink text-white shadow-sm"
          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
      )}
    >
      {label}
    </button>
  );
}

function SectionCard({
  icon,
  title,
  subtitle,
  children
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="mb-5">
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="text-base font-semibold text-claro-ink">{title}</h2>
        </div>
        {subtitle ? <p className="mt-1 text-sm text-slate-500">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

function EditableListCard({
  icon,
  title,
  subtitle,
  emptyText,
  addLabel,
  onAdd,
  children
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  emptyText: string;
  addLabel: string;
  onAdd: () => void;
  children: React.ReactNode[];
}) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {icon}
            <h2 className="text-base font-semibold text-claro-ink">{title}</h2>
          </div>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        </div>
        <button
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-50 px-3.5 text-xs font-semibold text-claro-blue transition hover:bg-blue-100"
          type="button"
          onClick={onAdd}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {addLabel}
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {children.length > 0 ? (
          children
        ) : (
          <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-sm text-slate-500">
            {emptyText}
          </p>
        )}
      </div>
    </section>
  );
}

function ItemBox({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
      <div className="mt-3 flex justify-end">
        <button
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-claro-rose"
          type="button"
          onClick={onRemove}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
          Remove
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <div className="mt-1.5">{children}</div>
      {hint ? <p className="mt-1 text-[11px] font-normal text-slate-500">{hint}</p> : null}
    </label>
  );
}

function updateRow<T extends Record<string, unknown>, K extends keyof T>(
  items: T[],
  index: number,
  key: K,
  value: T[K]
): T[] {
  return items.map((item, i) => (i === index ? { ...item, [key]: value } : item));
}

function formatLabel(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function computeBmi(heightCm: string, weightKg: string) {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!h || !w || h < 30 || w < 1) return null;
  const meters = h / 100;
  const bmi = w / (meters * meters);
  if (!Number.isFinite(bmi)) return null;
  const rounded = bmi.toFixed(1);
  const note =
    bmi < 18.5 ? "underweight" : bmi < 25 ? "normal range" : bmi < 30 ? "above typical" : "high";
  return { value: rounded, note };
}

function calculateCompletion(profile: ProfilePayload) {
  const values = [
    profile.age,
    profile.gender,
    profile.height_cm,
    profile.weight_kg,
    profile.blood_group,
    profile.occupation,
    profile.exercise,
    profile.sleep_hours,
    profile.preferred_language,
    profile.food_preference,
    profile.location,
    profile.privacy_consent
  ];
  const completed = values.filter((value) => value !== "" && value !== false && value !== null).length;
  return Math.round((completed / values.length) * 100);
}

function validateProfile(profile: ProfilePayload): { message: string; tab?: ProfileTab } | null {
  if (profile.age !== "" && (profile.age < 0 || profile.age > 130))
    return { message: "Age must be between 0 and 130.", tab: "about" };
  if (profile.height_cm && (Number(profile.height_cm) < 30 || Number(profile.height_cm) > 260))
    return { message: "Height must be between 30 and 260 cm.", tab: "about" };
  if (profile.weight_kg && (Number(profile.weight_kg) < 1 || Number(profile.weight_kg) > 350))
    return { message: "Weight must be between 1 and 350 kg.", tab: "about" };
  if (profile.sleep_hours && (Number(profile.sleep_hours) < 0 || Number(profile.sleep_hours) > 24))
    return { message: "Sleep hours must be between 0 and 24.", tab: "lifestyle" };
  if (!profile.privacy_consent)
    return {
      message: "Please check privacy consent before saving your profile.",
      tab: "privacy"
    };
  return null;
}

function toApiPayload(profile: ProfilePayload) {
  return {
    age: profile.age === "" ? null : profile.age,
    gender: profile.gender,
    height_cm: profile.height_cm || null,
    weight_kg: profile.weight_kg || null,
    blood_group: profile.blood_group,
    occupation: profile.occupation,
    smoking: profile.smoking,
    alcohol: profile.alcohol,
    exercise: profile.exercise,
    sleep_hours: profile.sleep_hours || null,
    pregnancy_status: profile.gender === "male" ? "" : profile.pregnancy_status,
    preferred_language: profile.preferred_language,
    food_preference: profile.food_preference,
    location: profile.location,
    privacy_consent: profile.privacy_consent,
    allergies: profile.allergies.filter((item) => item.name.trim()),
    known_conditions: profile.known_conditions
      .filter((item) => item.name.trim())
      .map((item) => ({
        ...item,
        diagnosed_year: item.diagnosed_year ? Number(item.diagnosed_year) : null
      })),
    family_history: profile.family_history.filter((item) => item.relation.trim() && item.condition.trim()),
    emergency_contacts: profile.emergency_contacts.filter((item) => item.name.trim() && item.phone.trim())
  };
}

function mapProfileResponse(data: ProfileResponse): ProfilePayload {
  return {
    ...initialProfile,
    ...data,
    age: data.age ?? "",
    height_cm: data.height_cm ?? "",
    weight_kg: data.weight_kg ?? "",
    sleep_hours: data.sleep_hours ?? "",
    allergies: data.allergies ?? [],
    known_conditions:
      data.known_conditions?.map((item) => ({
        ...item,
        diagnosed_year: item.diagnosed_year ? String(item.diagnosed_year) : ""
      })) ?? [],
    family_history: data.family_history ?? [],
    emergency_contacts: data.emergency_contacts ?? []
  };
}
