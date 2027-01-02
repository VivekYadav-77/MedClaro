"use client";

import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  HeartPulse,
  KeyRound,
  Languages,
  Loader2,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
  Trash2,
  UserRound
} from "lucide-react";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { Modal } from "@/components/design-system";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, accountsApi } from "@/lib/api";
import { compressFileForUpload, formatFileSize } from "@/lib/file-compression";
import { getUserDisplayName, type SessionUser, useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type AccountTab = "info" | "security" | "manage";

type InfoForm = {
  first_name: string;
  last_name: string;
  username: string;
  phone_number: string;
  bio: string;
  timezone: string;
};

type Banner = {
  tone: "success" | "error";
  text: string;
} | null;

type ChangePasswordResponse = {
  detail?: string;
  token: string;
  user: SessionUser;
};

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Australia/Sydney",
  "Pacific/Auckland"
];

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-claro-blue focus:ring-2 focus:ring-blue-100";

function toInfoForm(user?: SessionUser | null): InfoForm {
  return {
    first_name: user?.first_name ?? "",
    last_name: user?.last_name ?? "",
    username: user?.username ?? "",
    phone_number: user?.phone_number ?? "",
    bio: user?.bio ?? "",
    timezone: user?.timezone || "UTC"
  };
}

function extractApiError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.details && typeof error.details === "object") {
    const details = error.details as Record<string, unknown>;
    if (typeof details.detail === "string" && details.detail.trim()) {
      return details.detail;
    }
    for (const [key, value] of Object.entries(details)) {
      const text = Array.isArray(value) ? value[0] : value;
      if (typeof text === "string" && text.trim()) {
        if (key === "non_field_errors") return text;
        return text;
      }
    }
  }
  return fallback;
}

function extractFieldErrors(error: unknown): Record<string, string> {
  const mapped: Record<string, string> = {};
  if (error instanceof ApiError && error.details && typeof error.details === "object") {
    const details = error.details as Record<string, unknown>;
    for (const [key, value] of Object.entries(details)) {
      const first = Array.isArray(value) ? value[0] : value;
      if (typeof first === "string" && first.trim()) {
        mapped[key] = first;
      }
    }
  }
  return mapped;
}

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function getPasswordStrength(password: string): { score: number; label: string; color: string } {
  if (!password) return { score: 0, label: "", color: "bg-slate-200" };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (score <= 2) return { score: 1, label: "Weak", color: "bg-rose-500" };
  if (score === 3) return { score: 2, label: "Fair", color: "bg-amber-500" };
  if (score === 4) return { score: 3, label: "Good", color: "bg-claro-blue" };
  return { score: 4, label: "Strong", color: "bg-emerald-600" };
}

export default function AccountPage() {
  const router = useRouter();
  const { token, user, isReady, isSignedIn, signIn, updateUser, refreshUser, signOut } = useSession();

  const [tab, setTab] = useState<AccountTab>("info");
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<Banner>(null);

  // Account info state
  const [info, setInfo] = useState<InfoForm>(() => toInfoForm(user));
  const [infoSnapshot, setInfoSnapshot] = useState("");
  const [infoErrors, setInfoErrors] = useState<Record<string, string>>({});
  const [savingInfo, setSavingInfo] = useState(false);

  // Avatar state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarDragging, setAvatarDragging] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  // Email change state
  const [emailInput, setEmailInput] = useState(user?.email ?? "");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailErrors, setEmailErrors] = useState<Record<string, string>>({});
  const [savingEmail, setSavingEmail] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [savingPassword, setSavingPassword] = useState(false);

  // Delete account modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const isInfoDirty = useMemo(
    () => infoSnapshot !== "" && JSON.stringify(info) !== infoSnapshot,
    [info, infoSnapshot]
  );

  const emailChanged = useMemo(
    () => emailInput.trim().toLowerCase() !== (user?.email ?? "").trim().toLowerCase(),
    [emailInput, user?.email]
  );

  const timezoneOptions = useMemo(() => {
    const current = info.timezone || "UTC";
    return COMMON_TIMEZONES.includes(current)
      ? COMMON_TIMEZONES
      : [current, ...COMMON_TIMEZONES];
  }, [info.timezone]);

  const passwordStrength = useMemo(() => getPasswordStrength(newPassword), [newPassword]);

  useEffect(() => {
    if (!isReady) return;
    if (!isSignedIn || !token) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    refreshUser()
      .then((fresh) => {
        if (!active || !fresh) return;
        const form = toInfoForm(fresh);
        setInfo(form);
        setInfoSnapshot(JSON.stringify(form));
        setEmailInput(fresh.email ?? "");
      })
      .catch(() => {
        if (!active) return;
        const form = toInfoForm(user);
        setInfo(form);
        setInfoSnapshot(JSON.stringify(form));
        setEmailInput(user?.email ?? "");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isSignedIn, token]);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  function updateInfoField<K extends keyof InfoForm>(key: K, value: InfoForm[K]) {
    setInfo((prev) => ({ ...prev, [key]: value }));
    setInfoErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (banner?.tone === "success") setBanner(null);
  }

  function applyBrowserTimezone() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) {
        updateInfoField("timezone", tz);
      }
    } catch {
      // Ignore if browser does not expose timezone.
    }
  }

  async function handleAvatarFile(file?: File | null) {
    if (!file || !token) return;
    setBanner(null);

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setBanner({
        tone: "error",
        text: "Please upload a JPG, PNG, WebP, or GIF image."
      });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setBanner({
        tone: "error",
        text: "Profile photo must be 5 MB or smaller."
      });
      return;
    }

    const localPreview = URL.createObjectURL(file);
    setAvatarPreview(localPreview);
    setAvatarBusy(true);

    try {
      const compression =
        file.type === "image/gif"
          ? null
          : await compressFileForUpload(file, "balanced", {
              maxDimOverride: 512,
              qualityOverride: 0.8
            });
      const uploadFile = compression?.file ?? file;
      const updated = await accountsApi.uploadAvatar<SessionUser>(uploadFile, token);
      updateUser(updated);
      setAvatarPreview(null);
      setBanner({
        tone: "success",
        text: compression?.wasCompressed
          ? `Profile photo updated (${formatFileSize(compression.originalBytes)} → ${formatFileSize(compression.compressedBytes)}, saved ${compression.savedPercent}%).`
          : "Profile photo updated."
      });
    } catch (error) {
      setAvatarPreview(null);
      setBanner({
        tone: "error",
        text: extractApiError(error, "Could not upload your profile photo. Try another image.")
      });
    } finally {
      setAvatarBusy(false);
      URL.revokeObjectURL(localPreview);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRemoveAvatar() {
    if (!token || !user?.avatar_url) return;
    setAvatarBusy(true);
    setBanner(null);

    try {
      const updated = await accountsApi.deleteAvatar<SessionUser>(token);
      updateUser(updated);
      setBanner({ tone: "success", text: "Profile photo removed." });
    } catch (error) {
      setBanner({
        tone: "error",
        text: extractApiError(error, "Could not remove your profile photo.")
      });
    } finally {
      setAvatarBusy(false);
    }
  }

  function handleAvatarDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setAvatarDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleAvatarFile(file);
  }

  async function handleSaveInfo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setBanner(null);
    setInfoErrors({});

    if (info.username.trim().length < 3) {
      setInfoErrors({ username: "Username must be at least 3 characters." });
      return;
    }

    setSavingInfo(true);
    try {
      const updated = await accountsApi.updateMe<SessionUser>(
        {
          first_name: info.first_name.trim(),
          last_name: info.last_name.trim(),
          username: info.username.trim(),
          phone_number: info.phone_number.trim(),
          bio: info.bio.trim(),
          timezone: info.timezone
        },
        token
      );
      updateUser(updated);
      const savedForm = toInfoForm(updated);
      setInfo(savedForm);
      setInfoSnapshot(JSON.stringify(savedForm));
      setBanner({ tone: "success", text: "Account details saved." });
    } catch (error) {
      const fieldErrors = extractFieldErrors(error);
      setInfoErrors(fieldErrors);
      setBanner({
        tone: "error",
        text: extractApiError(error, "Could not save your account details. Please review and try again.")
      });
    } finally {
      setSavingInfo(false);
    }
  }

  async function handleSaveEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setBanner(null);
    setEmailErrors({});

    if (!emailChanged) return;
    if (!emailPassword) {
      setEmailErrors({
        current_password: "Enter your current password to confirm this email change."
      });
      return;
    }

    setSavingEmail(true);
    try {
      const updated = await accountsApi.updateMe<SessionUser>(
        {
          email: emailInput.trim(),
          current_password: emailPassword
        },
        token
      );
      updateUser(updated);
      setEmailInput(updated.email ?? "");
      setEmailPassword("");
      setBanner({ tone: "success", text: "Email address updated." });
    } catch (error) {
      setEmailErrors(extractFieldErrors(error));
      setBanner({
        tone: "error",
        text: extractApiError(error, "Could not update your email address.")
      });
    } finally {
      setSavingEmail(false);
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setBanner(null);
    setPwErrors({});

    const nextErrors: Record<string, string> = {};
    if (!currentPassword) nextErrors.current_password = "Enter your current password.";
    if (newPassword.length < 8) nextErrors.new_password = "Use at least 8 characters.";
    if (newPassword && currentPassword && newPassword === currentPassword) {
      nextErrors.new_password = "Choose a different password than your current one.";
    }
    if (newPassword !== confirmPassword) {
      nextErrors.confirm_password = "New passwords do not match.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setPwErrors(nextErrors);
      return;
    }

    setSavingPassword(true);
    try {
      const response = await accountsApi.changePassword<ChangePasswordResponse>(
        {
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword
        },
        token
      );
      // Keep the current browser session signed in with the rotated token.
      signIn(response.token, response.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setShowCurrentPw(false);
      setShowNewPw(false);
      setBanner({
        tone: "success",
        text: "Password updated. You're still signed in here, and other devices have been signed out."
      });
    } catch (error) {
      setPwErrors(extractFieldErrors(error));
      setBanner({
        tone: "error",
        text: extractApiError(error, "Could not update your password. Check your entries and try again.")
      });
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleDeleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setDeleteError("");

    if (!deletePassword) {
      setDeleteError("Enter your current password to continue.");
      return;
    }
    if (deleteConfirm.trim().toUpperCase() !== "DELETE") {
      setDeleteError('Type "DELETE" to confirm.');
      return;
    }

    setDeleting(true);
    try {
      await accountsApi.deleteAccount(
        {
          current_password: deletePassword,
          confirmation: deleteConfirm.trim().toUpperCase()
        },
        token
      );
      setDeleteModalOpen(false);
      signOut();
      router.push("/signin");
    } catch (error) {
      setDeleteError(
        extractApiError(error, "Could not delete your account. Please verify your password.")
      );
    } finally {
      setDeleting(false);
    }
  }

  function handleSignOutEverywhere() {
    signOut();
    router.push("/signin");
  }

  if (!isReady || loading) {
    return (
      <div className="p-6">
        <LoadingState title="Loading your account" />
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

  const displayName = getUserDisplayName(user);
  const memberSince = formatDate(user?.date_joined);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 pb-28 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-claro-mint">Account Settings</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-claro-ink">
            Your account
          </h1>
          <p className="mt-2 max-w-xl text-base text-slate-600">
            Update your name, profile photo, email address, password, and account preferences in one simple place.
          </p>
        </div>

        <Link
          href="/profile"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
        >
          <HeartPulse className="h-4 w-4 text-claro-mint" aria-hidden />
          Health profile
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-hidden />
        </Link>
      </div>

      {/* Feedback Banner */}
      {banner ? (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={cn(
            "mt-5 flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm",
            banner.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          )}
        >
          {banner.tone === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
          )}
          <span className="flex-1">{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Hero Identity & Avatar Card */}
      <section
        className={cn(
          "mt-6 rounded-3xl border bg-white p-6 shadow-sm transition",
          avatarDragging ? "border-claro-blue bg-blue-50/40 ring-2 ring-blue-100" : "border-slate-200/80"
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setAvatarDragging(true);
        }}
        onDragLeave={() => setAvatarDragging(false)}
        onDrop={handleAvatarDrop}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-5">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={avatarBusy}
                aria-label="Change profile photo"
                className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-claro-blue focus-visible:ring-offset-2"
              >
                <UserAvatar user={user} size="xl" srcOverride={avatarPreview ?? undefined} />
                <span
                  className={cn(
                    "absolute inset-0 flex items-center justify-center rounded-full bg-slate-950/45 text-white transition",
                    avatarBusy ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                  )}
                >
                  {avatarBusy ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                  ) : (
                    <Camera className="h-5 w-5" aria-hidden />
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={avatarBusy}
                aria-label="Upload new photo"
                className="absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-claro-blue text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                onChange={(e) => void handleAvatarFile(e.target.files?.[0])}
              />
            </div>

            <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold text-claro-ink">{displayName}</h2>
              <p className="mt-0.5 truncate text-sm text-slate-600">
                @{user?.username}
                {user?.email ? <span className="text-slate-400"> · {user.email}</span> : null}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                  Member since {memberSince}
                </span>
                {user?.timezone ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600">
                    {user.timezone.replaceAll("_", " ")}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-blue-50 px-3.5 text-xs font-semibold text-claro-blue transition hover:bg-blue-100 disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden />
              {user?.avatar_url ? "Change photo" : "Upload photo"}
            </button>
            {user?.avatar_url ? (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void handleRemoveAvatar()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-claro-rose disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Remove
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">JPG, PNG, WebP or GIF · max 5 MB</span>
            )}
          </div>
        </div>
      </section>

      {/* Tabs */}
      <nav
        className="mt-7 flex gap-6 overflow-x-auto border-b border-slate-200 px-1"
        aria-label="Account sections"
      >
        {(
          [
            { key: "info", label: "Account Info" },
            { key: "security", label: "Email & Security" },
            { key: "manage", label: "Preferences & Privacy" }
          ] as Array<{ key: AccountTab; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              setTab(item.key);
              setBanner(null);
            }}
            className={cn(
              "shrink-0 border-b-2 pb-3 text-sm font-semibold transition",
              tab === item.key
                ? "border-claro-blue text-claro-blue"
                : "border-transparent text-slate-500 hover:text-claro-ink"
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Tab Content */}
      <div className="mt-6 space-y-5">
        {/* TAB 1: ACCOUNT INFO */}
        {tab === "info" ? (
          <form onSubmit={handleSaveInfo} className="space-y-5">
            <SectionCard
              icon={<UserRound className="h-4 w-4 text-claro-blue" aria-hidden />}
              title="Identity & contact"
              subtitle="This is how your name appears across MedClaro and shared family care circles."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name" error={infoErrors.first_name}>
                  <input
                    className={inputClass}
                    autoComplete="given-name"
                    placeholder="e.g. Priya"
                    value={info.first_name}
                    onChange={(e) => updateInfoField("first_name", e.target.value)}
                  />
                </Field>
                <Field label="Last name" error={infoErrors.last_name}>
                  <input
                    className={inputClass}
                    autoComplete="family-name"
                    placeholder="e.g. Sharma"
                    value={info.last_name}
                    onChange={(e) => updateInfoField("last_name", e.target.value)}
                  />
                </Field>
                <Field label="Username" error={infoErrors.username} hint="Used to sign in. Letters, numbers, and @/./+/-/_ only.">
                  <input
                    className={inputClass}
                    autoComplete="username"
                    placeholder="priya_sharma"
                    value={info.username}
                    onChange={(e) => updateInfoField("username", e.target.value)}
                  />
                </Field>
                <Field label="Phone number (optional)" error={infoErrors.phone_number}>
                  <input
                    className={inputClass}
                    autoComplete="tel"
                    placeholder="e.g. +91 98201 44567"
                    value={info.phone_number}
                    onChange={(e) => updateInfoField("phone_number", e.target.value)}
                  />
                </Field>
              </div>

              <div className="mt-4">
                <Field
                  label="Short bio (optional)"
                  error={infoErrors.bio}
                  hint={`${info.bio.length}/240 characters`}
                >
                  <textarea
                    className={cn(inputClass, "min-h-[84px] resize-none")}
                    maxLength={240}
                    placeholder="Optional note about yourself (for example, caregiver role or personal goal)."
                    value={info.bio}
                    onChange={(e) => updateInfoField("bio", e.target.value)}
                  />
                </Field>
              </div>
            </SectionCard>

            <SectionCard
              icon={<Globe className="h-4 w-4 text-claro-mint" aria-hidden />}
              title="Region & timezone"
              subtitle="Keeps daily check-ins, report dates, and reminders aligned with your local clock."
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Field label="Timezone" error={infoErrors.timezone}>
                    <select
                      className={inputClass}
                      value={info.timezone}
                      onChange={(e) => updateInfoField("timezone", e.target.value)}
                    >
                      {timezoneOptions.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz.replaceAll("_", " ")}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <button
                  type="button"
                  onClick={applyBrowserTimezone}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  Use device timezone
                </button>
              </div>
            </SectionCard>

            <div className="flex items-center justify-end gap-3">
              {isInfoDirty ? (
                <button
                  type="button"
                  onClick={() => {
                    const reset = toInfoForm(user);
                    setInfo(reset);
                    setInfoErrors({});
                  }}
                  className="min-h-11 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Discard
                </button>
              ) : null}
              <button
                type="submit"
                disabled={savingInfo || !isInfoDirty}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
              >
                {savingInfo ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" aria-hidden />
                    Save changes
                  </>
                )}
              </button>
            </div>

            {isInfoDirty ? (
              <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 md:bottom-5">
                <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 shadow-xl backdrop-blur">
                  <span className="text-sm font-medium text-slate-700">Unsaved account changes</span>
                  <button
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                    type="submit"
                    disabled={savingInfo}
                  >
                    <Check className="h-4 w-4" aria-hidden />
                    {savingInfo ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>
            ) : null}
          </form>
        ) : null}

        {/* TAB 2: EMAIL & SECURITY */}
        {tab === "security" ? (
          <div className="space-y-5">
            {/* Email Card */}
            <form onSubmit={handleSaveEmail}>
              <SectionCard
                icon={<Mail className="h-4 w-4 text-claro-blue" aria-hidden />}
                title="Email address"
                subtitle="Used for sign-in and receiving family care invitations."
              >
                <div className="space-y-4">
                  <Field
                    label="Email"
                    error={emailErrors.email}
                    hint={user?.email ? `Current email: ${user.email}` : "No email address set yet."}
                  >
                    <input
                      className={inputClass}
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        setEmailErrors({});
                      }}
                    />
                  </Field>

                  {emailChanged ? (
                    <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
                      <Field
                        label="Confirm with current password"
                        error={emailErrors.current_password}
                        hint="For your security, please verify your password before changing your email."
                      >
                        <input
                          className={inputClass}
                          type="password"
                          autoComplete="current-password"
                          placeholder="Enter current password"
                          value={emailPassword}
                          onChange={(e) => {
                            setEmailPassword(e.target.value);
                            setEmailErrors((prev) => ({ ...prev, current_password: "" }));
                          }}
                        />
                      </Field>
                      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEmailInput(user?.email ?? "");
                            setEmailPassword("");
                            setEmailErrors({});
                          }}
                          className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingEmail}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                        >
                          {savingEmail ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                              Updating...
                            </>
                          ) : (
                            "Update email"
                          )}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </SectionCard>
            </form>

            {/* Change Password Card */}
            <form onSubmit={handleChangePassword}>
              <SectionCard
                icon={<KeyRound className="h-4 w-4 text-claro-blue" aria-hidden />}
                title="Password"
                subtitle="Changing your password keeps you signed in here and signs out other devices."
              >
                <div className="space-y-4">
                  <Field label="Current password" error={pwErrors.current_password}>
                    <div className="relative">
                      <input
                        className={cn(inputClass, "pr-11")}
                        type={showCurrentPw ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Enter your current password"
                        value={currentPassword}
                        onChange={(e) => {
                          setCurrentPassword(e.target.value);
                          setPwErrors((prev) => ({ ...prev, current_password: "" }));
                        }}
                      />
                      <button
                        type="button"
                        aria-label={showCurrentPw ? "Hide current password" : "Show current password"}
                        onClick={() => setShowCurrentPw((v) => !v)}
                        className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        {showCurrentPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                      </button>
                    </div>
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="New password" error={pwErrors.new_password}>
                      <div className="relative">
                        <input
                          className={cn(inputClass, "pr-11")}
                          type={showNewPw ? "text" : "password"}
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPwErrors((prev) => ({ ...prev, new_password: "" }));
                          }}
                        />
                        <button
                          type="button"
                          aria-label={showNewPw ? "Hide new password" : "Show new password"}
                          onClick={() => setShowNewPw((v) => !v)}
                          className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          {showNewPw ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                        </button>
                      </div>
                    </Field>

                    <Field label="Confirm new password" error={pwErrors.confirm_password}>
                      <input
                        className={inputClass}
                        type={showNewPw ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Re-enter new password"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setPwErrors((prev) => ({ ...prev, confirm_password: "" }));
                        }}
                      />
                    </Field>
                  </div>

                  {newPassword ? (
                    <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-600">Password strength</span>
                        <span className="font-semibold text-claro-ink">{passwordStrength.label}</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <span
                            key={step}
                            className={cn(
                              "h-1.5 rounded-full transition",
                              step <= passwordStrength.score ? passwordStrength.color : "bg-slate-200"
                            )}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px]">
                        <RuleCheck met={newPassword.length >= 8} label="8+ characters" />
                        <RuleCheck
                          met={Boolean(newPassword && newPassword !== currentPassword)}
                          label="Different from current"
                        />
                        <RuleCheck
                          met={Boolean(confirmPassword && newPassword === confirmPassword)}
                          label="Matches confirmation"
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingPassword}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
                    >
                      {savingPassword ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                          Updating...
                        </>
                      ) : (
                        "Update password"
                      )}
                    </button>
                  </div>
                </div>
              </SectionCard>
            </form>

            {/* Session Snapshot */}
            <SectionCard
              icon={<Shield className="h-4 w-4 text-claro-mint" aria-hidden />}
              title="Sign-in activity"
              subtitle="A quick overview of your account details."
            >
              <dl className="grid gap-4 text-sm sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 px-4 py-3">
                  <dt className="text-xs font-medium text-slate-500">Account ID</dt>
                  <dd className="mt-1 font-semibold text-claro-ink">#{user?.id ?? "—"}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-4 py-3">
                  <dt className="text-xs font-medium text-slate-500">Member since</dt>
                  <dd className="mt-1 font-semibold text-claro-ink">{memberSince}</dd>
                </div>
                <div className="rounded-xl bg-slate-50 px-4 py-3">
                  <dt className="text-xs font-medium text-slate-500">Last sign-in</dt>
                  <dd className="mt-1 font-semibold text-claro-ink">{formatDateTime(user?.last_login)}</dd>
                </div>
              </dl>
            </SectionCard>
          </div>
        ) : null}

        {/* TAB 3: PREFERENCES & PRIVACY */}
        {tab === "manage" ? (
          <div className="space-y-5">
            <SectionCard
              icon={<ShieldCheck className="h-4 w-4 text-claro-mint" aria-hidden />}
              title="Related settings"
              subtitle="Everything else connected to your MedClaro workspace."
            >
              <div className="divide-y divide-slate-100">
                <QuickLinkRow
                  href="/profile"
                  icon={<HeartPulse className="h-4 w-4 text-claro-mint" aria-hidden />}
                  title="Personal Health Profile"
                  description="Allergies, conditions, blood group, body metrics, and emergency contacts."
                />
                <QuickLinkRow
                  href="/accessibility"
                  icon={<Languages className="h-4 w-4 text-claro-blue" aria-hidden />}
                  title="Language & Accessibility"
                  description="Senior mode, text size, contrast, read-aloud, and preferred language."
                />
                <QuickLinkRow
                  href="/privacy"
                  icon={<Shield className="h-4 w-4 text-slate-600" aria-hidden />}
                  title="Privacy Policy"
                  description="How MedClaro stores and protects your private medical records."
                />
              </div>
            </SectionCard>

            <SectionCard
              icon={<LogOut className="h-4 w-4 text-slate-600" aria-hidden />}
              title="Sign out"
              subtitle="End your active session and require your password the next time you sign in."
            >
              <button
                type="button"
                onClick={handleSignOutEverywhere}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" aria-hidden />
                Sign out of MedClaro
              </button>
            </SectionCard>

            <section className="rounded-2xl border border-rose-200/80 bg-rose-50/40 p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-rose-900">Delete account</h2>
                  <p className="mt-1 text-sm text-rose-800/80">
                    Permanently deletes your account, health profile, documents, and saved insights. This cannot be undone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError("");
                    setDeletePassword("");
                    setDeleteConfirm("");
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 text-sm font-semibold text-claro-rose transition hover:bg-rose-600 hover:text-white"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Delete account
                </button>
              </div>
            </section>
          </div>
        ) : null}
      </div>

      {/* Delete Confirmation Modal */}
      <Modal
        title="Delete your account?"
        open={deleteModalOpen}
        onClose={() => !deleting && setDeleteModalOpen(false)}
      >
        <form onSubmit={handleDeleteAccount} className="space-y-4">
          <p className="text-sm leading-6 text-slate-600">
            This will permanently remove <strong className="text-claro-ink">@{user?.username}</strong>, along with your health profile, uploaded medical documents, reports, and family care settings.
          </p>

          <Field label="Current password">
            <input
              className={inputClass}
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
          </Field>

          <Field label='Type "DELETE" to confirm'>
            <input
              className={inputClass}
              placeholder="DELETE"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
            />
          </Field>

          {deleteError ? (
            <p className="flex items-center gap-2 text-sm font-medium text-claro-rose">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
              {deleteError}
            </p>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteModalOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={deleting || deleteConfirm.trim().toUpperCase() !== "DELETE"}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-claro-rose px-4 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
            >
              {deleting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Deleting...
                </>
              ) : (
                "Permanently delete"
              )}
            </button>
          </div>
        </form>
      </Modal>
    </div>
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

function Field({
  label,
  hint,
  error,
  children
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1 text-[11px] font-medium text-claro-rose">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] font-normal text-slate-500">{hint}</p>
      ) : null}
    </label>
  );
}

function RuleCheck({ met, label }: { met: boolean; label: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 font-medium", met ? "text-emerald-700" : "text-slate-400")}>
      <Check className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}

function QuickLinkRow({
  href,
  icon,
  title,
  description
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-4 py-3.5 transition hover:text-claro-blue"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-50 ring-1 ring-slate-200/70">
          {icon}
        </span>
        <div>
          <p className="text-sm font-semibold text-claro-ink">{title}</p>
          <p className="mt-0.5 text-xs text-slate-500">{description}</p>
        </div>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
    </Link>
  );
}
