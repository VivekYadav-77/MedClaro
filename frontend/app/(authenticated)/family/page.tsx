"use client";

import Link from "next/link";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  Baby,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Droplets,
  ExternalLink,
  History,
  Loader2,
  Lock,
  Mail,
  MoreHorizontal,
  PauseCircle,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
  X
} from "lucide-react";
import {
  ConfirmDialog,
  FormField,
  InlineValidation,
  Modal,
  SuccessLine
} from "@/components/design-system";
import { LoadingState, UnauthorizedState } from "@/components/app-states";
import { ToastNotice } from "@/components/toast-provider";
import {
  CopyQuestionsButton,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { ChildGrowthPanel } from "@/components/child-growth-panel";
import { UserAvatar } from "@/components/user-avatar";
import {
  DoctorSummaryView,
  type FamilyDoctorSummary
} from "@/components/family/doctor-summary-view";
import {
  EmergencyQrView,
  type FamilyEmergencyShare
} from "@/components/family/emergency-qr-view";
import {
  AccessHistoryView,
  type FamilyAuditCategory,
  type FamilyAuditEvent
} from "@/components/family/access-history-view";
import {
  SharedPersonView,
  type EmergencyProfile,
  type SharedOverview,
  type SharedPermissionKey
} from "@/components/shared-person-view";
import { apiGet, apiJson } from "@/lib/api";
import { futureApi, type ChildGrowthProfile } from "@/lib/future-api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type PermissionKey = SharedPermissionKey;
type RoleKey = "owner" | "parent" | "child" | "doctor" | "caregiver" | "emergency_contact";
type PresetKey = "emergency_only" | "caregiver" | "doctor_visit" | "full_family" | "pause_all";
type SimplePreset = "full_family" | "caregiver" | "emergency_only";
type AuditCategory = FamilyAuditCategory;
type ActiveView = "home" | "summary" | "emergency" | "history" | "children";

type PermissionGrant = {
  id: number;
  permission: PermissionKey;
  is_allowed: boolean;
  expires_at: string | null;
  created_at: string;
};

type OutgoingGrant = {
  id: number;
  circle_id: number;
  circle_name: string;
  user: number | null;
  display_name: string;
  email: string;
  role: RoleKey;
  status: "invited" | "active" | "revoked";
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  permission_grants: PermissionGrant[];
  invitation_token?: string | null;
  invitation_status?: string | null;
  invitation_expired?: boolean;
  invite_path?: string | null;
  last_viewed_at?: string | null;
  earliest_expiry?: string | null;
  request_mutual?: boolean;
};

type IncomingGrant = {
  membership_id: number;
  circle_id: number;
  circle_name: string;
  owner_name: string;
  owner_email: string;
  owner_avatar_url?: string | null;
  blood_group: string;
  role: RoleKey;
  allowed_permissions: PermissionKey[];
  latest_health_score: number | null;
  health_status: string | null;
  urgent_alert_count: number;
  next_appointment_at?: string | null;
  next_appointment_title?: string | null;
  due_vaccine_count?: number;
  wearable_avg_steps?: number | null;
  last_updated: string;
};

type UnifiedConnection = {
  connection_key: string;
  direction: "mutual" | "incoming" | "outgoing";
  other_name: string;
  other_email: string;
  other_avatar_url?: string | null;
  blood_group: string;
  latest_health_score: number | null;
  health_status: string | null;
  urgent_alert_count: number;
  next_appointment_at?: string | null;
  next_appointment_title?: string | null;
  due_vaccine_count?: number;
  wearable_avg_steps?: number | null;
  last_updated: string;
  my_grant_to_them: OutgoingGrant | null;
  their_grant_to_me: IncomingGrant | null;
};

type FamilyCircle = {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  memberships: OutgoingGrant[];
};

type AuditEvent = FamilyAuditEvent;

type PendingInvite = {
  id: number;
  circle_name: string;
  invited_by_name: string;
  token: string;
  invite_path: string;
  status: string;
  is_expired: boolean;
  request_mutual?: boolean;
  expires_at: string;
  membership: OutgoingGrant;
};

type InvitePreview = {
  token: string;
  status: string;
  is_expired: boolean;
  request_mutual?: boolean;
  expires_at: string;
  circle_name: string;
  invited_by_name: string;
  role: RoleKey;
  allowed_permissions: PermissionKey[];
};

type DoctorSummary = FamilyDoctorSummary;
type EmergencyShare = FamilyEmergencyShare;

const SIMPLE_PRESETS: Array<{ key: SimplePreset; label: string; desc: string }> = [
  { key: "full_family", label: "Full health", desc: "All 10 areas incl. visits, vaccines & wearables" },
  { key: "caregiver", label: "Basic care", desc: "Allergies, meds, symptoms, visits & wearables" },
  { key: "emergency_only", label: "Emergency only", desc: "Blood group, allergies & contacts" }
];

const PERMISSION_META: Array<{ key: PermissionKey; label: string }> = [
  { key: "profile", label: "Profile & allergies" },
  { key: "reports", label: "Lab reports" },
  { key: "trends", label: "Health trends" },
  { key: "medications", label: "Medicines" },
  { key: "symptoms", label: "Symptoms" },
  { key: "journal", label: "Daily journal" },
  { key: "care_schedule", label: "Visits & vaccines" },
  { key: "wearables", label: "Activity & sleep" },
  { key: "doctor_summary", label: "Doctor summary" },
  { key: "emergency_profile", label: "Emergency card" }
];

const PRESET_PERMS: Record<SimplePreset, PermissionKey[]> = {
  full_family: PERMISSION_META.map((p) => p.key),
  caregiver: ["profile", "medications", "symptoms", "care_schedule", "wearables", "emergency_profile"],
  emergency_only: ["emergency_profile"]
};

const DOCTOR_VISIT_PERMS: PermissionKey[] = [
  "profile",
  "reports",
  "trends",
  "medications",
  "symptoms",
  "care_schedule",
  "doctor_summary"
];

type DetectedPreset = PresetKey | "custom";

const PRIVACY_PRESET_OPTIONS: Array<{
  key: PresetKey;
  label: string;
  shortLabel: string;
  desc: string;
  activeCardClass: string;
  activePillClass: string;
  activeBadgeClass: string;
  checkBgClass: string;
}> = [
  {
    key: "full_family",
    label: "Full health",
    shortLabel: "Full health",
    desc: "All 10 areas: reports, meds, daily, visits & wearables",
    activeCardClass: "border-emerald-600 bg-emerald-50/75 text-emerald-950 ring-2 ring-emerald-100",
    activePillClass: "border-emerald-600 bg-emerald-600 text-white shadow-sm",
    activeBadgeClass: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    checkBgClass: "bg-emerald-600 text-white"
  },
  {
    key: "caregiver",
    label: "Basic care",
    shortLabel: "Basic care",
    desc: "Profile, meds, symptoms, visits & activity",
    activeCardClass: "border-claro-blue bg-blue-50/75 text-slate-900 ring-2 ring-blue-100",
    activePillClass: "border-claro-blue bg-claro-blue text-white shadow-sm",
    activeBadgeClass: "bg-blue-50 text-claro-blue ring-1 ring-blue-200",
    checkBgClass: "bg-claro-blue text-white"
  },
  {
    key: "emergency_only",
    label: "Emergency only",
    shortLabel: "Emergency",
    desc: "Emergency card (blood group, allergies & contacts)",
    activeCardClass: "border-amber-500 bg-amber-50/80 text-amber-950 ring-2 ring-amber-100",
    activePillClass: "border-amber-500 bg-amber-500 text-white shadow-sm",
    activeBadgeClass: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
    checkBgClass: "bg-amber-500 text-white"
  },
  {
    key: "pause_all",
    label: "Paused",
    shortLabel: "Paused",
    desc: "Temporarily blocks all access without removing",
    activeCardClass: "border-rose-500 bg-rose-50/80 text-rose-950 ring-2 ring-rose-100",
    activePillClass: "border-rose-600 bg-rose-600 text-white shadow-sm",
    activeBadgeClass: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    checkBgClass: "bg-rose-600 text-white"
  }
];

function sameKeySet(a: PermissionKey[], b: PermissionKey[]) {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((item) => setB.has(item));
}

function getGrantPrivacySummary(grant: OutgoingGrant) {
  const now = Date.now();
  const activeGrants = grant.permission_grants.filter(
    (g) => g.is_allowed && (!g.expires_at || new Date(g.expires_at).getTime() > now)
  );
  const activeKeys = activeGrants.map((g) => g.permission);
  const count = activeKeys.length;
  const total = PERMISSION_META.length;

  let preset: DetectedPreset = "custom";
  let label = "Custom";
  let badgeClass = "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200";
  let dotClass = "bg-indigo-500";

  if (count === 0) {
    preset = "pause_all";
    label = "Paused";
    badgeClass = "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
    dotClass = "bg-rose-500";
  } else if (sameKeySet(activeKeys, PRESET_PERMS.full_family)) {
    preset = "full_family";
    label = "Full health";
    badgeClass = "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    dotClass = "bg-emerald-500";
  } else if (sameKeySet(activeKeys, PRESET_PERMS.caregiver)) {
    preset = "caregiver";
    label = "Basic care";
    badgeClass = "bg-blue-50 text-claro-blue ring-1 ring-blue-200";
    dotClass = "bg-claro-blue";
  } else if (sameKeySet(activeKeys, PRESET_PERMS.emergency_only)) {
    preset = "emergency_only";
    label = "Emergency only";
    badgeClass = "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    dotClass = "bg-amber-500";
  } else if (sameKeySet(activeKeys, DOCTOR_VISIT_PERMS)) {
    preset = "doctor_visit";
    label = "Doctor visit";
    badgeClass = "bg-teal-50 text-teal-700 ring-1 ring-teal-200";
    dotClass = "bg-teal-500";
  }

  const expiringDates = activeGrants
    .map((g) => (g.expires_at ? new Date(g.expires_at).getTime() : null))
    .filter((t): t is number => t !== null && Number.isFinite(t))
    .sort((a, b) => a - b);

  const earliestExpiry = expiringDates.length ? new Date(expiringDates[0]).toISOString() : null;

  return {
    activeKeys,
    preset,
    label,
    count,
    total,
    isPaused: count === 0,
    earliestExpiry,
    badgeClass,
    dotClass
  };
}

function guessDurationFromExpiry(earliestExpiry: string | null): string {
  if (!earliestExpiry) return "ongoing";
  const remainingDays = (new Date(earliestExpiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  if (remainingDays <= 1.5) return "1";
  if (remainingDays <= 10) return "7";
  return "30";
}

const DURATION_OPTIONS = [
  { hours: 6, label: "6h" },
  { hours: 24, label: "24h" },
  { hours: 72, label: "3 days" },
  { hours: 168, label: "7 days" }
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatDateTime(iso?: string | null) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function extractApiError(err: unknown, fallback: string) {
  if (err && typeof err === "object" && "details" in err) {
    const details = (err as { details?: unknown }).details;
    if (details && typeof details === "object" && "detail" in details) {
      return String((details as { detail: unknown }).detail);
    }
  }
  return fallback;
}

function simpleStatusLine(conn: UnifiedConnection) {
  const my = conn.my_grant_to_them;
  const theirs = conn.their_grant_to_me;
  if (theirs) {
    if (conn.urgent_alert_count > 0) {
      return `${conn.urgent_alert_count} alert${conn.urgent_alert_count > 1 ? "s" : ""} to check`;
    }
    if (theirs.latest_health_score !== null) {
      return `Score ${theirs.latest_health_score}/100 · Looking steady`;
    }
    return "Health shared with you";
  }
  if (my?.status === "invited") {
    return my.invitation_expired ? "Invite link expired" : "Waiting for reply";
  }
  if (my?.status === "revoked") return "Removed";
  return "Can view your shared health";
}

function FamilyCareContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteQueryToken = searchParams.get("invite") ?? "";
  const { token, user, isReady } = useSession();

  const [view, setView] = useState<ActiveView>("home");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Data
  const [circles, setCircles] = useState<FamilyCircle[]>([]);
  const [connections, setConnections] = useState<UnifiedConnection[]>([]);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [urlInvitePreview, setUrlInvitePreview] = useState<InvitePreview | null>(null);
  const [summaries, setSummaries] = useState<DoctorSummary[]>([]);
  const [emergencyPreview, setEmergencyPreview] = useState<EmergencyProfile | null>(null);
  const [emergencyShares, setEmergencyShares] = useState<EmergencyShare[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditCategory, setAuditCategory] = useState<AuditCategory>("all");
  const [childProfiles, setChildProfiles] = useState<ChildGrowthProfile[]>([]);

  // Navigation
  const [openMembershipId, setOpenMembershipId] = useState<number | null>(null);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  // Centered Privacy Modal (no tall right-side drawer!)
  const [privacyConnKey, setPrivacyConnKey] = useState<string | null>(null);
  const [privacyDuration, setPrivacyDuration] = useState<string>("ongoing");
  const [savedPrivacyDuration, setSavedPrivacyDuration] = useState<string>("ongoing");
  const [showFineTune, setShowFineTune] = useState(false);
  const [busyPerm, setBusyPerm] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<number | null>(null);
  const [busyPresetKey, setBusyPresetKey] = useState<string | null>(null);
  const [modalFeedback, setModalFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  // Simplified Add Family Member Modal (3 decisions + collapsed Customize)
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [invitePreset, setInvitePreset] = useState<SimplePreset>("full_family");
  const [inviteMutual, setInviteMutual] = useState(true);
  const [inviteRole, setInviteRole] = useState<Exclude<RoleKey, "owner">>("caregiver");
  const [inviteCustomPerms, setInviteCustomPerms] = useState<PermissionKey[]>(PRESET_PERMS.full_family);
  const [showInviteCustom, setShowInviteCustom] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);

  // Accept mutual opt-in
  const [shareBackChoices, setShareBackChoices] = useState<Record<string, { enabled: boolean; preset: SimplePreset }>>({});
  const [inviteBusyToken, setInviteBusyToken] = useState("");

  // Share back modal (for existing one-way connections)
  const [shareBackTarget, setShareBackTarget] = useState<{ membershipId: number; name: string } | null>(null);
  const [shareBackPreset, setShareBackPreset] = useState<SimplePreset>("full_family");
  const [savingShareBack, setSavingShareBack] = useState(false);

  // Doctor & Emergency actions
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [shareLabel, setShareLabel] = useState("Emergency card");
  const [shareHours, setShareHours] = useState(72);
  const [shareKeepSynced, setShareKeepSynced] = useState(true);
  const [creatingShare, setCreatingShare] = useState(false);
  const [refreshingShareToken, setRefreshingShareToken] = useState("");

  // Confirms
  const [removeTarget, setRemoveTarget] = useState<OutgoingGrant | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<FamilyCircle | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<SharedOverview | null>(null);
  const [revokeShareTarget, setRevokeShareTarget] = useState<EmergencyShare | null>(null);

  const primaryCircle = circles[0] ?? null;
  const activeSummary = summaries[0] ?? null;
  const activeShares = emergencyShares.filter((s) => s.is_active && !s.is_expired);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const openConnection = useMemo(
    () => connections.find((c) => c.their_grant_to_me?.membership_id === openMembershipId) ?? null,
    [connections, openMembershipId]
  );

  const privacyConnection = useMemo(
    () => connections.find((c) => c.connection_key === privacyConnKey) ?? null,
    [connections, privacyConnKey]
  );

  const switchOptions = useMemo(
    () =>
      connections
        .filter((c) => c.their_grant_to_me)
        .map((c) => ({ membershipId: c.their_grant_to_me!.membership_id, name: c.other_name })),
    [connections]
  );

  const loadAll = useCallback(async (authToken: string) => {
    setError("");
    const [circlesRes, connRes, pendingRes, summariesRes, sharesRes, previewRes, childrenRes] =
      await Promise.allSettled([
        apiGet<FamilyCircle[]>("/family-care/circles/", authToken),
        apiGet<UnifiedConnection[]>("/family-care/connections/", authToken),
        apiGet<PendingInvite[]>("/family-care/invitations/pending/", authToken),
        apiGet<DoctorSummary[]>("/family-care/doctor-summaries/", authToken),
        apiGet<EmergencyShare[]>("/family-care/emergency-shares/", authToken),
        apiGet<EmergencyProfile>("/family-care/emergency-shares/preview/", authToken),
        futureApi.listChildren(authToken)
      ]);
    const failed: string[] = [];
    if (circlesRes.status === "fulfilled") setCircles(circlesRes.value);
    else failed.push("circles");
    if (connRes.status === "fulfilled") setConnections(connRes.value);
    else failed.push("connections");
    if (pendingRes.status === "fulfilled") setPendingInvites(pendingRes.value);
    else failed.push("invitations");
    if (summariesRes.status === "fulfilled") setSummaries(summariesRes.value);
    else failed.push("summaries");
    if (sharesRes.status === "fulfilled") setEmergencyShares(sharesRes.value);
    else failed.push("emergency cards");
    if (previewRes.status === "fulfilled") setEmergencyPreview(previewRes.value);
    if (childrenRes.status === "fulfilled") setChildProfiles(childrenRes.value);
    if (failed.length) setError(`Could not load ${failed.join(", ")}. Please refresh.`);
  }, []);

  const loadAudit = useCallback(
    async (authToken: string, circleId: number, category: AuditCategory) => {
      try {
        const q = category === "all" ? "" : `?category=${category}`;
        const events = await apiGet<AuditEvent[]>(`/family-care/circles/${circleId}/audit/${q}`, authToken);
        setAuditEvents(events);
      } catch {
        setAuditEvents([]);
      }
    },
    []
  );

  useEffect(() => {
    if (!isReady) return;
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    loadAll(token).finally(() => setLoading(false));
  }, [isReady, token, loadAll]);

  useEffect(() => {
    if (!token || !inviteQueryToken) {
      setUrlInvitePreview(null);
      return;
    }
    apiGet<InvitePreview>(`/family-care/invitations/${encodeURIComponent(inviteQueryToken)}/preview/`, token)
      .then((p) => {
        if (p.status === "pending" && !p.is_expired) setUrlInvitePreview(p);
        else setError(p.is_expired ? "That invite link has expired." : "That invite is no longer active.");
      })
      .catch(() => setUrlInvitePreview(null));
  }, [token, inviteQueryToken]);

  useEffect(() => {
    if (token && view === "history" && primaryCircle) {
      void loadAudit(token, primaryCircle.id, auditCategory);
    }
  }, [token, view, primaryCircle?.id, auditCategory, loadAudit]);

  useEffect(() => {
    if (!openMenuKey) return;
    function handleOutsideClick(event: MouseEvent) {
      if (openMenuRef.current && !openMenuRef.current.contains(event.target as Node)) {
        setOpenMenuKey(null);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenMenuKey(null);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [openMenuKey]);

  function openPrivacyModal(conn: UnifiedConnection, expandFineTune = false) {
    const my = conn.my_grant_to_them;
    if (!my) return;
    const summary = getGrantPrivacySummary(my);
    const detectedDuration = guessDurationFromExpiry(summary.earliestExpiry);
    setOpenMenuKey(null);
    setModalFeedback(null);
    setShowFineTune(expandFineTune || summary.preset === "custom");
    setPrivacyDuration(detectedDuration);
    setSavedPrivacyDuration(detectedDuration);
    setPrivacyConnKey(conn.connection_key);
  }

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? "" : prev)), 4000);
  }

  async function copyLink(url: string, label: string) {
    try {
      await navigator.clipboard.writeText(url);
      flash(`${label} copied.`);
    } catch {
      setError("Could not copy link automatically.");
    }
  }

  function openAddModal() {
    setInviteName("");
    setInviteEmail("");
    setInvitePreset("full_family");
    setInviteCustomPerms(PRESET_PERMS.full_family);
    setInviteMutual(true);
    setInviteRole("caregiver");
    setShowInviteCustom(false);
    setInviteOpen(true);
  }

  async function handleInviteSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token || !inviteName.trim()) return;
    setSendingInvite(true);
    setError("");
    try {
      let circleId = primaryCircle?.id;
      if (!circleId) {
        const created = await apiJson<FamilyCircle>("/family-care/circles/", {
          method: "POST",
          token,
          body: { name: "Family Care Circle", description: "Trusted family sharing health updates." }
        });
        circleId = created.id;
      }
      const inv = await apiJson<{ invite_path: string }>(`/family-care/circles/${circleId}/invite/`, {
        method: "POST",
        token,
        body: {
          display_name: inviteName.trim(),
          email: inviteEmail.trim(),
          role: inviteRole,
          expires_in_days: 14,
          permissions: inviteCustomPerms,
          request_mutual: inviteMutual
        }
      });
      setInviteOpen(false);
      await loadAll(token);
      if (typeof window !== "undefined") {
        await navigator.clipboard?.writeText(`${window.location.origin}${inv.invite_path}`).catch(() => undefined);
      }
      flash("Invite created and link copied!");
    } catch (err) {
      setError(extractApiError(err, "Could not send invite."));
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleAccept(tok: string) {
    if (!token) return;
    const choice = shareBackChoices[tok] ?? { enabled: false, preset: "full_family" as SimplePreset };
    setInviteBusyToken(tok);
    setError("");
    try {
      const res = await apiJson<{ membership_id: number; is_mutual: boolean }>(
        `/family-care/invitations/${encodeURIComponent(tok)}/accept/`,
        { method: "POST", token, body: { share_back: choice.enabled, share_back_preset: choice.preset } }
      );
      setUrlInvitePreview(null);
      if (inviteQueryToken) router.replace("/family");
      await loadAll(token);
      setOpenMembershipId(res.membership_id);
      flash(res.is_mutual ? "Two-way sharing active!" : "Connected!");
    } catch (err) {
      setError(extractApiError(err, "Could not accept invite."));
    } finally {
      setInviteBusyToken("");
    }
  }

  async function handleDecline(tok: string) {
    if (!token) return;
    setInviteBusyToken(tok);
    try {
      await apiJson(`/family-care/invitations/${encodeURIComponent(tok)}/decline/`, { method: "POST", token });
      setUrlInvitePreview(null);
      if (inviteQueryToken) router.replace("/family");
      await loadAll(token);
      flash("Invite declined.");
    } catch (err) {
      setError(extractApiError(err, "Could not decline invite."));
    } finally {
      setInviteBusyToken("");
    }
  }

  async function handleShareBack() {
    if (!token || !shareBackTarget) return;
    setSavingShareBack(true);
    try {
      await apiJson(`/family-care/shared-with-me/${shareBackTarget.membershipId}/share-back/`, {
        method: "POST",
        token,
        body: { preset: shareBackPreset }
      });
      setShareBackTarget(null);
      await loadAll(token);
      flash(`Now sharing mutually with ${shareBackTarget.name}!`);
    } catch (err) {
      setError(extractApiError(err, "Could not enable mutual sharing."));
    } finally {
      setSavingShareBack(false);
    }
  }

  async function handleResend(my: OutgoingGrant) {
    if (!token) return;
    try {
      const inv = await apiJson<{ invite_path: string }>(
        `/family-care/circles/${my.circle_id}/members/${my.id}/resend/`,
        { method: "POST", token }
      );
      await loadAll(token);
      if (typeof window !== "undefined") {
        await navigator.clipboard?.writeText(`${window.location.origin}${inv.invite_path}`).catch(() => undefined);
      }
      flash(`Fresh link copied for ${my.display_name}.`);
    } catch (err) {
      setError(extractApiError(err, "Could not refresh link."));
    }
  }

  function durationToDays(value = privacyDuration): number | null {
    if (value === "1") return 1;
    if (value === "7") return 7;
    if (value === "30") return 30;
    return null;
  }

  async function handlePreset(
    my: OutgoingGrant,
    preset: PresetKey,
    options?: { overrideDuration?: string; insideModal?: boolean }
  ) {
    if (!token) return;
    const durationVal = options?.overrideDuration ?? (options?.insideModal ? privacyDuration : "ongoing");
    const days = preset === "pause_all" ? null : durationToDays(durationVal);
    setBusyPerm(true);
    setBusyMemberId(my.id);
    setBusyPresetKey(`${my.id}:${preset}`);
    if (options?.insideModal) setModalFeedback(null);
    setError("");
    try {
      await apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/apply-preset/`, {
        method: "POST",
        token,
        body: { preset, expires_in_days: days }
      });
      await loadAll(token);
      if (options?.insideModal) {
        setSavedPrivacyDuration(preset === "pause_all" ? "ongoing" : durationVal);
        if (preset === "pause_all") setPrivacyDuration("ongoing");
      }
      const presetLabel = PRIVACY_PRESET_OPTIONS.find((o) => o.key === preset)?.label ?? preset;
      const msg =
        preset === "pause_all"
          ? `Paused sharing with ${my.display_name}.`
          : `${my.display_name} set to ${presetLabel}${days ? ` for ${days === 1 ? "24 hours" : `${days} days`}` : " (ongoing)"}.`;
      if (options?.insideModal) {
        setModalFeedback({ tone: "success", text: msg });
      }
      flash(msg);
    } catch (err) {
      const msg = extractApiError(err, "Could not update privacy.");
      if (options?.insideModal) {
        setModalFeedback({ tone: "error", text: msg });
      } else {
        setError(msg);
      }
    } finally {
      setBusyPerm(false);
      setBusyMemberId(null);
      setBusyPresetKey(null);
    }
  }

  async function handleApplyDuration(my: OutgoingGrant) {
    if (!token) return;
    const summary = getGrantPrivacySummary(my);
    if (summary.isPaused) return;
    const days = durationToDays(privacyDuration);
    setBusyPerm(true);
    setBusyMemberId(my.id);
    setModalFeedback(null);
    try {
      if (summary.preset !== "custom" && summary.preset !== "pause_all") {
        await apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/apply-preset/`, {
          method: "POST",
          token,
          body: { preset: summary.preset, expires_in_days: days }
        });
      } else {
        await Promise.all(
          summary.activeKeys.map((perm) =>
            apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/permissions/`, {
              method: "POST",
              token,
              body: { permission: perm, is_allowed: true, expires_in_days: days }
            })
          )
        );
      }
      await loadAll(token);
      setSavedPrivacyDuration(privacyDuration);
      setModalFeedback({
        tone: "success",
        text: days
          ? `Access duration updated to ${days === 1 ? "24 hours" : `${days} days`}.`
          : "Access duration set to ongoing."
      });
    } catch (err) {
      setModalFeedback({ tone: "error", text: extractApiError(err, "Could not update duration.") });
    } finally {
      setBusyPerm(false);
      setBusyMemberId(null);
    }
  }

  async function handleToggle(my: OutgoingGrant, permission: PermissionKey, next: boolean) {
    if (!token) return;
    setBusyPerm(true);
    setBusyMemberId(my.id);
    setModalFeedback(null);
    try {
      await apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/permissions/`, {
        method: "POST",
        token,
        body: { permission, is_allowed: next, expires_in_days: next ? durationToDays() : null }
      });
      await loadAll(token);
      const label = PERMISSION_META.find((p) => p.key === permission)?.label ?? permission;
      setModalFeedback({
        tone: "success",
        text: `${label} ${next ? "enabled" : "turned off"} for ${my.display_name}.`
      });
    } catch (err) {
      setModalFeedback({ tone: "error", text: extractApiError(err, "Could not update toggle.") });
    } finally {
      setBusyPerm(false);
      setBusyMemberId(null);
    }
  }

  async function handleRemove() {
    if (!token || !removeTarget) return;
    try {
      await apiJson(`/family-care/circles/${removeTarget.circle_id}/members/${removeTarget.id}/revoke/`, {
        method: "POST",
        token
      });
      setRemoveTarget(null);
      setPrivacyConnKey(null);
      await loadAll(token);
      flash("Access removed.");
    } catch (err) {
      setError(extractApiError(err, "Could not remove member."));
    }
  }

  async function handleLeave() {
    if (!token || !leaveTarget) return;
    try {
      await apiJson(`/family-care/shared-with-me/${leaveTarget.membership_id}/leave/`, {
        method: "POST",
        token
      });
      setLeaveTarget(null);
      setOpenMembershipId(null);
      await loadAll(token);
      flash("You left this connection.");
    } catch (err) {
      setError(extractApiError(err, "Could not leave connection."));
    }
  }

  async function handleArchiveCircle() {
    if (!token || !archiveTarget) return;
    try {
      await apiJson(`/family-care/circles/${archiveTarget.id}/archive/`, { method: "POST", token });
      setArchiveTarget(null);
      setView("home");
      await loadAll(token);
      flash("Circle archived.");
    } catch (err) {
      setError(extractApiError(err, "Could not archive circle."));
    }
  }

  async function handleGenerateSummary() {
    if (!token) return;
    setGeneratingSummary(true);
    try {
      const created = await apiJson<DoctorSummary>("/family-care/doctor-summaries/", { method: "POST", token, body: {} });
      setSummaries((prev) => [created, ...prev]);
      flash("Doctor summary ready.");
    } catch (err) {
      setError(extractApiError(err, "Could not generate summary."));
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function handleCreateQr() {
    if (!token) return;
    setCreatingShare(true);
    try {
      const created = await apiJson<EmergencyShare>("/family-care/emergency-shares/", {
        method: "POST",
        token,
        body: {
          expires_in_hours: shareHours,
          label: shareLabel.trim() || "Emergency card",
          keep_synced: shareKeepSynced
        }
      });
      setEmergencyShares((prev) => [created, ...prev]);
      flash(shareKeepSynced ? "Live-synced emergency QR ready." : "Emergency QR snapshot ready.");
    } catch (err) {
      setError(extractApiError(err, "Could not create QR card."));
    } finally {
      setCreatingShare(false);
    }
  }

  async function handleRefreshQr(share: EmergencyShare) {
    if (!token) return;
    setRefreshingShareToken(share.token);
    try {
      const updated = await apiJson<EmergencyShare>(
        `/family-care/emergency-shares/${encodeURIComponent(share.token)}/refresh/`,
        { method: "POST", token }
      );
      setEmergencyShares((prev) => prev.map((s) => (s.token === updated.token ? updated : s)));
      flash(`Refreshed "${updated.label}" with your latest critical health data.`);
    } catch (err) {
      setError(extractApiError(err, "Could not refresh QR data."));
    } finally {
      setRefreshingShareToken("");
    }
  }

  async function handleToggleQrSync(share: EmergencyShare) {
    if (!token) return;
    const next = share.keep_synced === false;
    try {
      const updated = await apiJson<EmergencyShare>(
        `/family-care/emergency-shares/${encodeURIComponent(share.token)}/`,
        { method: "PATCH", token, body: { keep_synced: next } }
      );
      setEmergencyShares((prev) => prev.map((s) => (s.token === updated.token ? updated : s)));
      flash(next ? "Live-sync enabled on emergency card." : "Emergency card locked to current snapshot.");
    } catch (err) {
      setError(extractApiError(err, "Could not update sync setting."));
    }
  }

  async function handleRevokeQr() {
    if (!token || !revokeShareTarget) return;
    try {
      const updated = await apiJson<EmergencyShare>(
        `/family-care/emergency-shares/${encodeURIComponent(revokeShareTarget.token)}/revoke/`,
        { method: "POST", token }
      );
      setEmergencyShares((prev) => prev.map((s) => (s.token === updated.token ? updated : s)));
      setRevokeShareTarget(null);
      flash("Emergency card revoked.");
    } catch (err) {
      setError(extractApiError(err, "Could not revoke card."));
    }
  }

  if (!isReady || loading) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <LoadingState title="Loading Family Care..." />
      </div>
    );
  }

  if (!token || !user) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-12">
        <UnauthorizedState />
      </div>
    );
  }

  // Opening a loved one's Health Space takes over cleanly (1 level deep!)
  if (openMembershipId) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-3 print:hidden">
          <ToastNotice tone="error" message={error} onDismiss={() => setError("")} />
          <ToastNotice tone="success" message={notice} onDismiss={() => setNotice("")} />
        </div>
        <SharedPersonView
          membershipId={openMembershipId}
          token={token}
          isMutual={openConnection?.direction === "mutual"}
          switchOptions={switchOptions}
          onSwitchPerson={(id) => setOpenMembershipId(id)}
          onBack={() => setOpenMembershipId(null)}
          onShareBack={
            openConnection && openConnection.direction === "incoming"
              ? () => {
                  setShareBackPreset("full_family");
                  setShareBackTarget({ membershipId: openMembershipId, name: openConnection.other_name });
                }
              : undefined
          }
          onLeave={(ov) => setLeaveTarget(ov)}
        />
        <Modal
          title={`Share your health with ${shareBackTarget?.name ?? ""}`}
          open={Boolean(shareBackTarget)}
          onClose={() => setShareBackTarget(null)}
        >
          <ShareBackBody
            preset={shareBackPreset}
            setPreset={setShareBackPreset}
            busy={savingShareBack}
            onCancel={() => setShareBackTarget(null)}
            onConfirm={() => void handleShareBack()}
          />
        </Modal>
        <ConfirmDialog
          open={Boolean(leaveTarget)}
          title="Leave connection?"
          message={`Stop viewing ${leaveTarget?.owner_name ?? "this person"}'s shared health records?`}
          confirmLabel="Leave"
          onCancel={() => setLeaveTarget(null)}
          onConfirm={() => void handleLeave()}
        />
      </div>
    );
  }

  // Modular sub-view: My Doctor Summary
  if (view === "summary") {
    return (
      <DoctorSummaryView
        summaries={summaries}
        generating={generatingSummary}
        notice={notice}
        onClearNotice={() => setNotice("")}
        onBack={() => setView("home")}
        onGenerate={handleGenerateSummary}
      />
    );
  }

  // Modular sub-view: My Emergency QR
  if (view === "emergency") {
    return (
      <EmergencyQrView
        origin={origin}
        preview={emergencyPreview}
        shares={emergencyShares}
        shareLabel={shareLabel}
        shareHours={shareHours}
        keepSynced={shareKeepSynced}
        creatingShare={creatingShare}
        refreshingToken={refreshingShareToken}
        revokeTarget={revokeShareTarget}
        notice={notice}
        onClearNotice={() => setNotice("")}
        onBack={() => setView("home")}
        onShareLabelChange={setShareLabel}
        onShareHoursChange={setShareHours}
        onKeepSyncedChange={setShareKeepSynced}
        onCreateQr={handleCreateQr}
        onRefreshShare={handleRefreshQr}
        onToggleSync={handleToggleQrSync}
        onCopyLink={copyLink}
        onRequestRevoke={(s) => setRevokeShareTarget(s)}
        onCancelRevoke={() => setRevokeShareTarget(null)}
        onConfirmRevoke={handleRevokeQr}
      />
    );
  }

  // Quiet sub-view: Child Growth Profiles & Charts
  if (view === "children") {
    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setView("home")}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Family Care
          </button>
          <Link href="/care?tab=vaccinations" className="text-xs font-semibold text-claro-blue hover:underline">
            Manage pediatric vaccines →
          </Link>
        </div>

        <ToastNotice tone="error" message={error} onDismiss={() => setError("")} />
        <ToastNotice tone="success" message={notice} onDismiss={() => setNotice("")} />

        <ChildGrowthPanel
          token={token}
          profiles={childProfiles}
          onRefresh={() => loadAll(token)}
          onBanner={(b) => (b.tone === "error" ? setError(b.text) : flash(b.text))}
        />
      </div>
    );
  }

  // Modular sub-view: Access History & Settings
  if (view === "history") {
    const removedList = connections.filter(
      (c) => !c.their_grant_to_me && c.my_grant_to_them?.status === "revoked"
    );
    return (
      <AccessHistoryView
        primaryCircle={primaryCircle}
        auditEvents={auditEvents}
        auditCategory={auditCategory}
        removedList={removedList}
        archiveTarget={archiveTarget}
        notice={notice}
        onClearNotice={() => setNotice("")}
        onBack={() => setView("home")}
        onCategoryChange={setAuditCategory}
        onRequestArchive={(circle) => setArchiveTarget(circle)}
        onCancelArchive={() => setArchiveTarget(null)}
        onConfirmArchive={handleArchiveCircle}
        onReinvite={(c) => {
          if (c.my_grant_to_them) void handleResend(c.my_grant_to_them);
        }}
      />
    );
  }

  // MAIN SINGLE CALM SCREEN
  const visibleConnections = connections.filter(
    (c) => c.their_grant_to_me || c.my_grant_to_them?.status !== "revoked"
  );
  const outgoingConnections = visibleConnections.filter(
    (c) => c.my_grant_to_them && c.my_grant_to_them.status !== "revoked"
  );
  const removedConnections = connections.filter(
    (c) => !c.their_grant_to_me && c.my_grant_to_them?.status === "revoked"
  );

  const incomingBanners = [
    ...(urlInvitePreview
      ? [{
          token: urlInvitePreview.token,
          name: urlInvitePreview.invited_by_name,
          circle: urlInvitePreview.circle_name,
          mutualRequested: Boolean(urlInvitePreview.request_mutual)
        }]
      : []),
    ...pendingInvites
      .filter((i) => i.token !== urlInvitePreview?.token)
      .map((i) => ({
        token: i.token,
        name: i.invited_by_name,
        circle: i.circle_name,
        mutualRequested: Boolean(i.request_mutual)
      }))
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      {/* Ultra-Clean Header: Title + 1 Primary Button */}
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Family Care
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Check on loved ones or share your health safely.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
        >
          <UserPlus className="h-4 w-4" aria-hidden />
          Add Member
        </button>
      </header>

      <ToastNotice tone="error" message={error} onDismiss={() => setError("")} />
      <ToastNotice tone="success" message={notice} onDismiss={() => setNotice("")} />

      {/* Clean Incoming Invites */}
      {incomingBanners.map((inv) => {
        const choice = shareBackChoices[inv.token] ?? { enabled: false, preset: "full_family" as SimplePreset };
        return (
          <section key={inv.token} className="space-y-3 rounded-3xl border border-blue-200 bg-blue-50/70 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-claro-blue text-white">
                  <Mail className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {inv.name} wants to connect with you
                  </p>
                  <p className="text-xs text-slate-600">
                    {inv.mutualRequested ? "Mutual two-way sharing requested" : inv.circle}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={inviteBusyToken === inv.token}
                  onClick={() => void handleDecline(inv.token)}
                  className="min-h-9 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700"
                >
                  Decline
                </button>
                <button
                  type="button"
                  disabled={inviteBusyToken === inv.token}
                  onClick={() => void handleAccept(inv.token)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  {inviteBusyToken === inv.token ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Accept
                </button>
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-2xl bg-white/80 px-3.5 py-2.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={choice.enabled}
                onChange={(e) =>
                  setShareBackChoices((prev) => ({
                    ...prev,
                    [inv.token]: { ...choice, enabled: e.target.checked }
                  }))
                }
                className="h-4 w-4 rounded accent-claro-blue"
              />
              Also share my health back with {inv.name}
            </label>
          </section>
        );
      })}

      {/* UNIFIED CLEAN PEOPLE LIST */}
      {visibleConnections.length ? (
        <section className="space-y-2.5">
          {visibleConnections.map((conn) => {
            const my = conn.my_grant_to_them;
            const theirs = conn.their_grant_to_me;
            const clickable = Boolean(theirs);
            const menuIsOpen = openMenuKey === conn.connection_key;
            const fullInviteUrl = my?.invite_path ? `${origin}${my.invite_path}` : "";
            const privacySummary = my && my.status !== "revoked" ? getGrantPrivacySummary(my) : null;

            const tagText =
              conn.direction === "mutual"
                ? "Mutual"
                : conn.direction === "incoming"
                  ? "Shared with you"
                  : my?.status === "invited"
                    ? "Waiting"
                    : "Can view you";

            return (
              <div
                key={conn.connection_key}
                ref={menuIsOpen ? openMenuRef : undefined}
                className="relative flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-slate-300"
              >
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => theirs && setOpenMembershipId(theirs.membership_id)}
                  className={cn(
                    "flex min-w-[200px] flex-1 items-center gap-3.5 text-left",
                    clickable ? "cursor-pointer" : "cursor-default"
                  )}
                >
                  <UserAvatar
                    srcOverride={conn.other_avatar_url}
                    user={{
                      id: 0,
                      username: conn.other_name,
                      email: conn.other_email || "",
                      display_name: conn.other_name
                    }}
                    size="md"
                    className="h-12 w-12 rounded-2xl"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-base font-semibold text-slate-900">{conn.other_name}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          conn.direction === "mutual"
                            ? "bg-emerald-50 text-emerald-700"
                            : theirs
                              ? "bg-blue-50 text-claro-blue"
                              : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {tagText}
                      </span>
                      {privacySummary ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            privacySummary.badgeClass
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", privacySummary.dotClass)} aria-hidden />
                          {privacySummary.label}
                        </span>
                      ) : null}
                      {my?.earliest_expiry &&
                      (new Date(my.earliest_expiry).getTime() - Date.now()) / 86400000 <= 7 ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                          Expires {formatLocalDate(my.earliest_expiry)}
                        </span>
                      ) : null}
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 truncate text-xs",
                        conn.urgent_alert_count > 0 ? "font-semibold text-rose-700" : "text-slate-500"
                      )}
                    >
                      {simpleStatusLine(conn)}
                    </p>
                    {(conn.next_appointment_at ||
                      (conn.due_vaccine_count ?? 0) > 0 ||
                      conn.wearable_avg_steps != null) ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                        {conn.next_appointment_at ? (
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-medium text-claro-blue">
                            Visit {formatLocalDate(conn.next_appointment_at)}
                          </span>
                        ) : null}
                        {(conn.due_vaccine_count ?? 0) > 0 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            {conn.due_vaccine_count} vaccine(s) due
                          </span>
                        ) : null}
                        {conn.wearable_avg_steps != null ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                            {conn.wearable_avg_steps.toLocaleString()} steps/d
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  {conn.direction === "incoming" && theirs ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShareBackPreset("full_family");
                        setShareBackTarget({ membershipId: theirs.membership_id, name: conn.other_name });
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                      Share back
                    </button>
                  ) : null}
                  {my && my.status !== "revoked" ? (
                    <button
                      type="button"
                      onClick={() => openPrivacyModal(conn)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:border-claro-blue/50 hover:bg-blue-50 hover:text-claro-blue"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden />
                      Privacy
                    </button>
                  ) : null}
                  {clickable ? (
                    <button
                      type="button"
                      onClick={() => theirs && setOpenMembershipId(theirs.membership_id)}
                      aria-label={`Open ${conn.other_name}'s health space`}
                      className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setOpenMenuKey(menuIsOpen ? null : conn.connection_key)}
                    className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
                    aria-label={`More options for ${conn.other_name}`}
                    aria-expanded={menuIsOpen}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                {/* Quiet ⋯ Action Menu */}
                {menuIsOpen ? (
                  <div className="absolute right-4 top-16 z-20 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
                    {my && my.status !== "revoked" ? (
                      <button
                        type="button"
                        onClick={() => openPrivacyModal(conn, true)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
                        Customize areas
                      </button>
                    ) : null}
                    {my && my.status === "invited" && fullInviteUrl && !my.invitation_expired ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuKey(null);
                          void copyLink(fullInviteUrl, "Invite link");
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                        Copy invite link
                      </button>
                    ) : null}
                    {my && my.status === "invited" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuKey(null);
                          void handleResend(my);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                        Refresh invite link
                      </button>
                    ) : null}
                    {my && my.status !== "revoked" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuKey(null);
                          setRemoveTarget(my);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        Remove access
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-sm">
          <Users className="mx-auto h-10 w-10 text-claro-blue" aria-hidden />
          <h2 className="mt-3 text-lg font-semibold text-slate-900">No family members yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
            Add a parent, partner, or caregiver to check on each other&rsquo;s health in one simple place.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add Family Member
          </button>
        </div>
      )}

      {/* FRONT-AND-CENTER PRIVACY & SHARING SECTION */}
      <section
        id="privacy-sharing"
        className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
              <ShieldCheck className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Privacy &amp; Sharing</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Choose exactly who can see your health. Changes apply immediately.
              </p>
            </div>
          </div>
          {primaryCircle ? (
            <button
              type="button"
              onClick={() => setView("history")}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <History className="h-3.5 w-3.5" aria-hidden />
              Access history
            </button>
          ) : null}
        </div>

        {outgoingConnections.length ? (
          <div className="mt-5 space-y-3">
            {outgoingConnections.map((conn) => {
              const my = conn.my_grant_to_them!;
              const summary = getGrantPrivacySummary(my);
              const isRowBusy = busyMemberId === my.id;
              return (
                <div
                  key={`privacy-${conn.connection_key}`}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/55 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                        {initials(conn.other_name)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {conn.other_name}
                          </p>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                              summary.badgeClass
                            )}
                          >
                            <span className={cn("h-1.5 w-1.5 rounded-full", summary.dotClass)} aria-hidden />
                            {summary.label}
                            {!summary.isPaused ? ` · ${summary.count}/${summary.total}` : ""}
                          </span>
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                          <span>{my.status === "invited" ? "Invite pending" : "Active member"}</span>
                          <span>·</span>
                          <span>
                            {summary.isPaused
                              ? "Cannot view records"
                              : summary.earliestExpiry
                                ? `Expires ${formatDateTime(summary.earliestExpiry)}`
                                : "Ongoing"}
                          </span>
                          {my.last_viewed_at ? (
                            <>
                              <span>·</span>
                              <span>Last viewed {formatDateTime(my.last_viewed_at)}</span>
                            </>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openPrivacyModal(conn, true)}
                      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-claro-blue/50 hover:text-claro-blue"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
                      Customize
                    </button>
                  </div>

                  {/* Direct 1-click access level selector with unmistakable active state */}
                  <div
                    className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
                    role="radiogroup"
                    aria-label={`Access level for ${conn.other_name}`}
                  >
                    {PRIVACY_PRESET_OPTIONS.map((opt) => {
                      const isSelected = summary.preset === opt.key;
                      const isClicking = busyPresetKey === `${my.id}:${opt.key}`;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          disabled={isRowBusy || isSelected}
                          onClick={() => void handlePreset(my, opt.key)}
                          className={cn(
                            "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition",
                            isSelected
                              ? opt.activePillClass
                              : opt.key === "pause_all"
                                ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100",
                            isRowBusy && !isClicking && "opacity-60"
                          )}
                        >
                          {isClicking ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : isSelected ? (
                            <Check className="h-3.5 w-3.5" aria-hidden />
                          ) : opt.key === "pause_all" ? (
                            <PauseCircle className="h-3.5 w-3.5" aria-hidden />
                          ) : null}
                          <span>{opt.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  {summary.preset === "custom" || summary.preset === "doctor_visit" ? (
                    <p className="mt-2 text-[11px] font-medium text-indigo-700">
                      Currently using a {summary.label.toLowerCase()} mix ({summary.count} of {summary.total} areas shared). Pick a level above or click Customize to adjust individual areas.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center">
            <p className="text-sm font-medium text-slate-700">
              Nobody currently has access to your health data.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Add a family member or share back from an existing connection to manage their permissions here.
            </p>
          </div>
        )}
      </section>

      {/* QUIET UTILITY STRIP */}
      <section className="grid gap-3 pt-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setView("summary")}
          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-claro-blue/50"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-claro-blue">
              <Stethoscope className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">My Doctor Summary</p>
              <p className="text-xs text-slate-500">
                {activeSummary ? `Updated ${formatLocalDate(activeSummary.generated_at)}` : "1-page visit brief"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
        </button>

        <button
          type="button"
          onClick={() => setView("emergency")}
          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-rose-300"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-50 text-rose-600">
              <QrCode className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">My Emergency QR</p>
              <p className="text-xs text-slate-500">
                {activeShares.length ? `${activeShares.length} active card(s)` : "Create scannable card"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
        </button>

        <button
          type="button"
          onClick={() => setView("children")}
          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition hover:border-teal-300"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-700">
              <Baby className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">Child Growth</p>
              <p className="text-xs text-slate-500">
                {childProfiles.length ? `${childProfiles.length} profile(s)` : "Growth & vaccines"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
        </button>
      </section>

      {/* Subtle Footer Link for History & Advanced Settings */}
      <div className="flex items-center justify-center gap-4 pt-1 text-xs text-slate-400">
        {primaryCircle ? (
          <button
            type="button"
            onClick={() => setView("history")}
            className="inline-flex items-center gap-1 font-medium hover:text-slate-700"
          >
            <History className="h-3.5 w-3.5" aria-hidden />
            View access history
          </button>
        ) : null}
        {removedConnections.length > 0 ? (
          <button
            type="button"
            onClick={() => setView("history")}
            className="hover:text-slate-700"
          >
            {removedConnections.length} removed
          </button>
        ) : null}
      </div>

      {/* SIMPLIFIED 3-STEP INVITE MODAL */}
      <Modal title="Add Family Member" open={inviteOpen} onClose={() => setInviteOpen(false)}>
        <form className="space-y-4" onSubmit={(e) => void handleInviteSubmit(e)}>
          <FormField label="Name">
            <input
              required
              placeholder="e.g., Mom, Priya, Dr. Rao"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />
          </FormField>

          <FormField label="Email">
            <input
              type="email"
              placeholder="lovedone@example.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />
          </FormField>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">What can they see?</p>
            {SIMPLE_PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setInvitePreset(p.key);
                  setInviteCustomPerms(PRESET_PERMS[p.key]);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left transition",
                  invitePreset === p.key ? "border-claro-blue bg-blue-50/60" : "border-slate-200 hover:bg-slate-50"
                )}
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">{p.label}</p>
                  <p className="text-xs text-slate-500">{p.desc}</p>
                </div>
                {invitePreset === p.key ? <Check className="h-4 w-4 text-claro-blue" /> : null}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={inviteMutual}
              onChange={(e) => setInviteMutual(e.target.checked)}
              className="h-4 w-4 rounded accent-claro-blue"
            />
            Ask them to share their health back (two-way)
          </label>

          {/* Progressive Disclosure for Power Users */}
          <div>
            <button
              type="button"
              onClick={() => setShowInviteCustom((v) => !v)}
              className="text-xs font-semibold text-slate-500 hover:text-claro-blue"
            >
              {showInviteCustom ? "Hide customize ⌄" : "Customize role or individual areas ›"}
            </button>
            {showInviteCustom ? (
              <div className="mt-3 space-y-3 rounded-2xl bg-slate-50 p-3">
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as Exclude<RoleKey, "owner">)}
                  className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium"
                >
                  <option value="parent">Parent</option>
                  <option value="child">Child</option>
                  <option value="caregiver">Caregiver / Partner</option>
                  <option value="doctor">Doctor</option>
                  <option value="emergency_contact">Emergency Contact</option>
                </select>
                <div className="flex flex-wrap gap-1.5">
                  {PERMISSION_META.map((perm) => {
                    const active = inviteCustomPerms.includes(perm.key);
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        onClick={() =>
                          setInviteCustomPerms((prev) =>
                            prev.includes(perm.key) ? prev.filter((k) => k !== perm.key) : [...prev, perm.key]
                          )
                        }
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                          active ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500"
                        )}
                      >
                        {active ? "✓ " : ""}{perm.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sendingInvite}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {sendingInvite ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Send Invite
            </button>
          </div>
        </form>
      </Modal>

      {/* CENTERED PRIVACY MODAL */}
      <Modal
        size="lg"
        title={`Privacy for ${privacyConnection?.other_name ?? ""}`}
        open={Boolean(privacyConnection?.my_grant_to_them)}
        onClose={() => {
          setPrivacyConnKey(null);
          setModalFeedback(null);
        }}
      >
        {privacyConnection?.my_grant_to_them ? (() => {
          const my = privacyConnection.my_grant_to_them;
          const grantMap = new Map(my.permission_grants.map((g) => [g.permission, g]));
          const summary = getGrantPrivacySummary(my);
          const durationDirty = !summary.isPaused && privacyDuration !== savedPrivacyDuration;
          const now = Date.now();
          return (
            <div className="max-h-[74vh] space-y-5 overflow-y-auto pr-1">
              {/* Active Status Summary Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-600">Currently selected:</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      summary.badgeClass
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", summary.dotClass)} aria-hidden />
                    {summary.label}
                  </span>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  {summary.isPaused
                    ? "0 of 8 areas shared"
                    : `${summary.count} of ${summary.total} areas · ${
                        summary.earliestExpiry ? `Expires ${formatDateTime(summary.earliestExpiry)}` : "Ongoing"
                      }`}
                </span>
              </div>

              {/* Inline feedback INSIDE modal */}
              {modalFeedback ? (
                <div
                  role={modalFeedback.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium",
                    modalFeedback.tone === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : "border-emerald-200 bg-emerald-50 text-emerald-900"
                  )}
                >
                  {modalFeedback.tone === "error" ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-claro-rose" aria-hidden />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-claro-mint" aria-hidden />
                  )}
                  <span>{modalFeedback.text}</span>
                </div>
              ) : null}

              {/* Radio-style selectable access level cards */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Access level
                </p>
                <div
                  className="grid gap-2.5 sm:grid-cols-2"
                  role="radiogroup"
                  aria-label={`Select access level for ${privacyConnection.other_name}`}
                >
                  {PRIVACY_PRESET_OPTIONS.map((opt) => {
                    const isSelected = summary.preset === opt.key;
                    const isClicking = busyPresetKey === `${my.id}:${opt.key}`;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={busyPerm}
                        onClick={() => void handlePreset(my, opt.key, { insideModal: true })}
                        className={cn(
                          "flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition",
                          isSelected
                            ? opt.activeCardClass
                            : opt.key === "pause_all"
                              ? "border-rose-200 bg-white text-rose-800 hover:bg-rose-50/70"
                              : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50",
                          busyPerm && !isClicking && "opacity-70"
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{opt.label}</span>
                          {isClicking ? (
                            <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-hidden />
                          ) : isSelected ? (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                                opt.checkBgClass
                              )}
                            >
                              <Check className="h-3 w-3" aria-hidden />
                              Selected
                            </span>
                          ) : (
                            <span className="h-4 w-4 rounded-full border border-slate-300 bg-white" aria-hidden />
                          )}
                        </div>
                        <span className="text-xs leading-5 opacity-80">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
                {summary.preset === "custom" || summary.preset === "doctor_visit" ? (
                  <p className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900">
                    <strong>{summary.label} selection active</strong> ({summary.count} of {summary.total} areas enabled). Choose a preset above to switch, or adjust individual toggles below.
                  </p>
                ) : null}
              </div>

              {/* Duration selector with explicit Apply action */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Duration
                </label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <select
                    value={privacyDuration}
                    disabled={busyPerm}
                    onChange={(e) => setPrivacyDuration(e.target.value)}
                    className="min-h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800 focus:border-claro-blue focus:outline-none"
                  >
                    <option value="ongoing">Ongoing (until I change it)</option>
                    <option value="1">24 hours</option>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                  </select>
                  {durationDirty ? (
                    <button
                      type="button"
                      disabled={busyPerm}
                      onClick={() => void handleApplyDuration(my)}
                      className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                    >
                      Apply duration
                    </button>
                  ) : null}
                </div>
                {summary.isPaused ? (
                  <p className="text-[11px] text-slate-500">
                    Access is currently paused. This duration will be used when you re-enable access.
                  </p>
                ) : null}
              </div>

              {my.last_viewed_at ? (
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  Last viewed: {formatDateTime(my.last_viewed_at)}
                </p>
              ) : null}

              {/* Individual Areas Fine-Tuning */}
              <div className="border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowFineTune((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-claro-blue hover:underline"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
                  {showFineTune
                    ? `Hide individual areas (${summary.count}/${summary.total} on)`
                    : `Fine-tune individual areas (${summary.count}/${summary.total} on)`}
                </button>
                {showFineTune ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {PERMISSION_META.map((perm) => {
                      const g = grantMap.get(perm.key);
                      const expired = g?.expires_at && new Date(g.expires_at).getTime() <= now;
                      const on = Boolean(g?.is_allowed && !expired);
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          disabled={busyPerm}
                          onClick={() => void handleToggle(my, perm.key, !on)}
                          className={cn(
                            "flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition",
                            on
                              ? "border-emerald-200 bg-emerald-50/60"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                          )}
                        >
                          <span className={cn("text-xs font-semibold", on ? "text-emerald-900" : "text-slate-700")}>
                            {perm.label}
                          </span>
                          <span
                            className={cn(
                              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition",
                              on ? "bg-emerald-600" : "bg-slate-300"
                            )}
                          >
                            <span
                              className={cn(
                                "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition",
                                on ? "translate-x-4" : "translate-x-1"
                              )}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setRemoveTarget(my)}
                  className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Remove {privacyConnection.other_name}
                </button>
                <p className="mt-1.5 text-center text-[11px] text-slate-400">
                  Use &ldquo;Paused&rdquo; above to temporarily pause access without removing them.
                </p>
              </div>
            </div>
          );
        })() : null}
      </Modal>

      <Modal
        title={`Share your health with ${shareBackTarget?.name ?? ""}`}
        open={Boolean(shareBackTarget)}
        onClose={() => setShareBackTarget(null)}
      >
        <ShareBackBody
          preset={shareBackPreset}
          setPreset={setShareBackPreset}
          busy={savingShareBack}
          onCancel={() => setShareBackTarget(null)}
          onConfirm={() => void handleShareBack()}
        />
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove member?"
        message={`Remove ${removeTarget?.display_name ?? "this member"}? Their access ends immediately.`}
        confirmLabel="Remove"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void handleRemove()}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive circle?"
        message="This hides the circle while keeping your access history."
        confirmLabel="Archive"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => void handleArchiveCircle()}
      />
    </div>
  );
}

function ShareBackBody({
  preset,
  setPreset,
  busy,
  onCancel,
  onConfirm
}: {
  preset: SimplePreset;
  setPreset: (p: SimplePreset) => void;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">Choose what they can see. Change it anytime.</p>
      {SIMPLE_PRESETS.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => setPreset(p.key)}
          className={cn(
            "flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left",
            preset === p.key ? "border-emerald-500 bg-emerald-50/70" : "border-slate-200 hover:bg-slate-50"
          )}
        >
          <div>
            <p className="text-sm font-semibold text-slate-900">{p.label}</p>
            <p className="text-xs text-slate-500">{p.desc}</p>
          </div>
          {preset === p.key ? <Check className="h-4 w-4 text-emerald-600" /> : null}
        </button>
      ))}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onCancel} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Share Back
        </button>
      </div>
    </div>
  );
}

export default function FamilyPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl px-6 py-12">
          <LoadingState title="Loading Family Care..." />
        </div>
      }
    >
      <FamilyCareContent />
    </Suspense>
  );
}
