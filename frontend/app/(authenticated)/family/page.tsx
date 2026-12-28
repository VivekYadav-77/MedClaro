"use client";

import Link from "next/link";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Droplets,
  ExternalLink,
  Eye,
  History,
  Loader2,
  Lock,
  Mail,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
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
import {
  CopyQuestionsButton,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { EmergencyQrCode } from "@/components/emergency-qr";
import {
  SharedPersonView,
  type EmergencyProfile,
  type SharedOverview,
  type SharedPermissionKey
} from "@/components/shared-person-view";
import { apiGet, apiJson } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type PermissionKey = SharedPermissionKey;
type RoleKey = "owner" | "parent" | "child" | "doctor" | "caregiver" | "emergency_contact";
type PresetKey = "emergency_only" | "caregiver" | "doctor_visit" | "full_family" | "pause_all";
type ShareBackPreset = "full_family" | "caregiver" | "emergency_only";
type AuditCategory = "all" | "views" | "ai" | "permissions" | "invites";
type TabKey = "circle" | "summary" | "emergency";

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
  request_mutual?: boolean;
};

type IncomingGrant = {
  membership_id: number;
  circle_id: number;
  circle_name: string;
  owner_name: string;
  owner_email: string;
  blood_group: string;
  role: RoleKey;
  allowed_permissions: PermissionKey[];
  latest_health_score: number | null;
  health_status: string | null;
  urgent_alert_count: number;
  last_updated: string;
};

type UnifiedConnection = {
  connection_key: string;
  direction: "mutual" | "incoming" | "outgoing";
  other_name: string;
  other_email: string;
  blood_group: string;
  latest_health_score: number | null;
  health_status: string | null;
  urgent_alert_count: number;
  last_updated: string;
  my_grant_to_them: OutgoingGrant | null;
  their_grant_to_me: IncomingGrant | null;
};

type FamilyCircle = {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  created_at: string;
  memberships: OutgoingGrant[];
};

type AuditEvent = {
  id: number;
  action: string;
  summary: string;
  created_at: string;
};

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
  circle_description: string;
  invited_by_name: string;
  member_display_name: string;
  role: RoleKey;
  email: string;
  allowed_permissions: PermissionKey[];
};

type DoctorSummary = {
  id: number;
  title: string;
  model_name: string;
  prompt_version: string;
  generated_at: string;
  questions_for_doctor: string[];
  summary_payload: {
    patient_identity?: {
      username?: string;
      age?: number | null;
      gender?: string;
      blood_group?: string;
      location?: string;
    };
    allergies?: Array<{ name: string; reaction?: string; severity?: string }>;
    active_medicines?: Array<{
      brand_name: string;
      strength?: string;
      frequency?: string;
    }>;
    past_medicines?: Array<{ brand_name: string; user_status?: string }>;
    mismatch_flags?: string[];
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
      active_medication_review: string;
      daily_progress_note: string;
    };
  };
};

type EmergencyShare = {
  id: number;
  label: string;
  token: string;
  qr_payload: { public_path?: string; access_path?: string; expires_at?: string };
  profile_payload: EmergencyProfile;
  is_active: boolean;
  is_expired: boolean;
  expires_at: string;
  last_accessed_at: string | null;
  created_at: string;
};

const PERMISSION_META: Array<{ key: PermissionKey; label: string; description: string }> = [
  { key: "profile", label: "Profile & allergies", description: "Blood group, conditions, allergies, contacts" },
  { key: "reports", label: "Lab reports", description: "Scores, biomarkers, guidance & summaries" },
  { key: "trends", label: "Health trends", description: "Long-term biomarker direction" },
  { key: "medications", label: "Medicines", description: "Active vs past meds, side effects & warnings" },
  { key: "symptoms", label: "Symptoms", description: "Ongoing and past symptom logs" },
  { key: "journal", label: "Daily journal", description: "Sleep, mood, BP, sugar, plans & notes" },
  { key: "doctor_summary", label: "Doctor summary", description: "AI pre-visit health briefs" },
  { key: "emergency_profile", label: "Emergency card", description: "Blood group, critical allergies & contacts" }
];

const ROLE_LABELS: Record<RoleKey, string> = {
  owner: "Owner",
  parent: "Parent",
  child: "Child",
  doctor: "Doctor",
  caregiver: "Caregiver",
  emergency_contact: "Emergency Contact"
};

const ROLE_DEFAULT_PREVIEW: Record<Exclude<RoleKey, "owner">, PermissionKey[]> = {
  parent: ["profile", "reports", "medications", "symptoms", "emergency_profile"],
  child: ["profile", "emergency_profile"],
  doctor: ["profile", "reports", "trends", "medications", "symptoms", "doctor_summary"],
  caregiver: ["profile", "medications", "symptoms", "emergency_profile"],
  emergency_contact: ["emergency_profile"]
};

const PRESET_OPTIONS: Array<{ key: PresetKey; label: string; tone?: "danger" }> = [
  { key: "emergency_only", label: "Emergency only" },
  { key: "caregiver", label: "Caregiver" },
  { key: "doctor_visit", label: "Doctor visit" },
  { key: "full_family", label: "Full family" },
  { key: "pause_all", label: "Pause all", tone: "danger" }
];

const SHARE_BACK_PRESETS: Array<{ key: ShareBackPreset; label: string; note: string }> = [
  { key: "full_family", label: "Full family", note: "All 8 health areas (full analysis & AI)" },
  { key: "caregiver", label: "Caregiver", note: "Profile, meds, symptoms & emergency" },
  { key: "emergency_only", label: "Emergency only", note: "Blood group, allergies & contacts only" }
];

const EXPIRY_OPTIONS: Array<{ days: number | null; label: string }> = [
  { days: null, label: "No expiry" },
  { days: 1, label: "24h" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" }
];

const DURATION_OPTIONS = [
  { hours: 6, label: "6 hours" },
  { hours: 24, label: "24 hours" },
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
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function statusPillClasses(status: string) {
  const s = status.toLowerCase();
  if (s === "active" || s === "good" || s === "stable") return "bg-emerald-50 text-emerald-700 ring-emerald-200/80";
  if (s === "invited" || s === "pending" || s === "needs_attention") return "bg-amber-50 text-amber-800 ring-amber-200/80";
  if (s === "revoked" || s === "critical" || s === "high") return "bg-rose-50 text-rose-700 ring-rose-200/80";
  return "bg-slate-100 text-slate-600 ring-slate-200/80";
}

function humanizeFlag(flag: string) {
  if (flag.startsWith("taking_expired_rx:")) return `Marked active on expired prescription: ${flag.split(":")[1]}`;
  if (flag.startsWith("stopped_for_side_effect:")) return `Previously stopped for side effects: ${flag.split(":")[1]}`;
  if (flag === "feels_worse_despite_stable_metrics") return "Feels worse despite steady logged numbers";
  if (flag === "feels_better_despite_worsening_metrics") return "Feels better while some logged metrics slipped";
  return flag.replaceAll("_", " ");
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

function FamilyCareContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteQueryToken = searchParams.get("invite") ?? "";
  const { token, user, isReady } = useSession();

  const [tab, setTab] = useState<TabKey>("circle");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Data state
  const [circles, setCircles] = useState<FamilyCircle[]>([]);
  const [selectedCircleId, setSelectedCircleId] = useState<number | null>(null);
  const [connections, setConnections] = useState<UnifiedConnection[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditCategory, setAuditCategory] = useState<AuditCategory>("all");
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [urlInvitePreview, setUrlInvitePreview] = useState<InvitePreview | null>(null);

  // Selected loved-one space
  const [openMembershipId, setOpenMembershipId] = useState<number | null>(null);
  const [openInitialSubTab, setOpenInitialSubTab] = useState<"overview" | "ai">("overview");

  // Doctor Summary & Emergency Card
  const [summaries, setSummaries] = useState<DoctorSummary[]>([]);
  const [selectedSummaryId, setSelectedSummaryId] = useState<number | null>(null);
  const [generatingSummary, setGeneratingSummary] = useState(false);

  const [emergencyPreview, setEmergencyPreview] = useState<EmergencyProfile | null>(null);
  const [emergencyShares, setEmergencyShares] = useState<EmergencyShare[]>([]);
  const [shareLabel, setShareLabel] = useState("Emergency profile");
  const [shareHours, setShareHours] = useState(72);
  const [creatingShare, setCreatingShare] = useState(false);

  // Opt-in mutual share state on Accept banners
  const [shareBackChoices, setShareBackChoices] = useState<Record<string, { enabled: boolean; preset: ShareBackPreset }>>({});

  // Share-back modal for existing one-way connections
  const [shareBackTarget, setShareBackTarget] = useState<{ membershipId: number; name: string } | null>(null);
  const [shareBackPreset, setShareBackPreset] = useState<ShareBackPreset>("full_family");
  const [savingShareBack, setSavingShareBack] = useState(false);

  // Circle & member controls
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [presetExpiryDays, setPresetExpiryDays] = useState<number | null>(null);
  const [applyingPresetFor, setApplyingPresetFor] = useState<number | null>(null);
  const [resendingFor, setResendingFor] = useState<number | null>(null);
  const [togglingKey, setTogglingKey] = useState<string>("");
  const [auditOpen, setAuditOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string>("");

  // Modals
  const [circleModalOpen, setCircleModalOpen] = useState(false);
  const [editingCircle, setEditingCircle] = useState<FamilyCircle | null>(null);
  const [circleName, setCircleName] = useState("");
  const [circleDesc, setCircleDesc] = useState("");
  const [savingCircle, setSavingCircle] = useState(false);

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<RoleKey, "owner">>("caregiver");
  const [invitePerms, setInvitePerms] = useState<PermissionKey[]>(PERMISSION_META.map((p) => p.key));
  const [inviteRequestMutual, setInviteRequestMutual] = useState(true);
  const [sendingInvite, setSendingInvite] = useState(false);

  const [revokeMemberTarget, setRevokeMemberTarget] = useState<OutgoingGrant | null>(null);
  const [archiveCircleTarget, setArchiveCircleTarget] = useState<FamilyCircle | null>(null);
  const [leaveTarget, setLeaveTarget] = useState<SharedOverview | null>(null);
  const [revokeShareTarget, setRevokeShareTarget] = useState<EmergencyShare | null>(null);
  const [inviteActionLoading, setInviteActionLoading] = useState<string>("");

  const activeCircle = useMemo(
    () => circles.find((c) => c.id === selectedCircleId) ?? circles[0] ?? null,
    [circles, selectedCircleId]
  );

  const activeSummary = useMemo(
    () => summaries.find((s) => s.id === selectedSummaryId) ?? summaries[0] ?? null,
    [summaries, selectedSummaryId]
  );

  const openConnection = useMemo(
    () => connections.find((c) => c.their_grant_to_me?.membership_id === openMembershipId) ?? null,
    [connections, openMembershipId]
  );

  const switchOptions = useMemo(
    () =>
      connections
        .filter((c) => c.their_grant_to_me)
        .map((c) => ({
          membershipId: c.their_grant_to_me!.membership_id,
          name: c.other_name
        })),
    [connections]
  );

  const loadAll = useCallback(async (authToken: string) => {
    setError("");
    const [circlesRes, connRes, pendingRes, summariesRes, sharesRes, previewRes] =
      await Promise.allSettled([
        apiGet<FamilyCircle[]>("/family-care/circles/", authToken),
        apiGet<UnifiedConnection[]>("/family-care/connections/", authToken),
        apiGet<PendingInvite[]>("/family-care/invitations/pending/", authToken),
        apiGet<DoctorSummary[]>("/family-care/doctor-summaries/", authToken),
        apiGet<EmergencyShare[]>("/family-care/emergency-shares/", authToken),
        apiGet<EmergencyProfile>("/family-care/emergency-shares/preview/", authToken)
      ]);

    const failed: string[] = [];
    if (circlesRes.status === "fulfilled") {
      setCircles(circlesRes.value);
      setSelectedCircleId((prev) =>
        prev && circlesRes.value.some((c) => c.id === prev) ? prev : circlesRes.value[0]?.id ?? null
      );
    } else failed.push("care circles");

    if (connRes.status === "fulfilled") setConnections(connRes.value);
    else failed.push("connections");

    if (pendingRes.status === "fulfilled") setPendingInvites(pendingRes.value);
    else failed.push("pending invitations");

    if (summariesRes.status === "fulfilled") {
      setSummaries(summariesRes.value);
      setSelectedSummaryId((prev) =>
        prev && summariesRes.value.some((s) => s.id === prev) ? prev : summariesRes.value[0]?.id ?? null
      );
    } else failed.push("doctor summaries");

    if (sharesRes.status === "fulfilled") setEmergencyShares(sharesRes.value);
    else failed.push("emergency cards");

    if (previewRes.status === "fulfilled") setEmergencyPreview(previewRes.value);
    else failed.push("emergency preview");

    if (failed.length) {
      setError(`Could not load ${failed.join(", ")}. Please refresh or try again.`);
    }
  }, []);

  const loadAudit = useCallback(
    async (authToken: string, circleId: number, category: AuditCategory) => {
      try {
        const query = category === "all" ? "" : `?category=${category}`;
        const events = await apiGet<AuditEvent[]>(
          `/family-care/circles/${circleId}/audit/${query}`,
          authToken
        );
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
    loadAll(token)
      .catch((err) => setError(extractApiError(err, "Unable to load Family Care right now.")))
      .finally(() => setLoading(false));
  }, [isReady, token, loadAll]);

  useEffect(() => {
    if (!token || !inviteQueryToken) {
      setUrlInvitePreview(null);
      return;
    }
    apiGet<InvitePreview>(
      `/family-care/invitations/${encodeURIComponent(inviteQueryToken)}/preview/`,
      token
    )
      .then((preview) => {
        if (preview.status === "pending" && !preview.is_expired) setUrlInvitePreview(preview);
        else {
          setUrlInvitePreview(null);
          setError(
            preview.is_expired
              ? "That invitation link has expired. Ask the sender to refresh it."
              : "That invitation is no longer pending."
          );
        }
      })
      .catch(() => setUrlInvitePreview(null));
  }, [token, inviteQueryToken]);

  useEffect(() => {
    if (!token || !activeCircle) {
      setAuditEvents([]);
      return;
    }
    void loadAudit(token, activeCircle.id, auditCategory);
  }, [token, activeCircle?.id, auditCategory, loadAudit]);

  function flashNotice(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice((prev) => (prev === message ? "" : prev)), 4000);
  }

  async function copyText(id: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      flashNotice(`${label} copied to clipboard.`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
    } catch {
      setError("Could not copy automatically. Please copy the link manually.");
    }
  }

  function getShareBackChoice(tok: string) {
    return shareBackChoices[tok] ?? { enabled: false, preset: "full_family" as ShareBackPreset };
  }

  function updateShareBackChoice(tok: string, patch: Partial<{ enabled: boolean; preset: ShareBackPreset }>) {
    setShareBackChoices((prev) => ({
      ...prev,
      [tok]: { ...getShareBackChoice(tok), ...patch }
    }));
  }

  async function handleAcceptInvite(inviteToken: string) {
    if (!token) return;
    const choice = getShareBackChoice(inviteToken);
    setInviteActionLoading(inviteToken);
    setError("");
    try {
      const res = await apiJson<{ membership_id: number; is_mutual: boolean }>(
        `/family-care/invitations/${encodeURIComponent(inviteToken)}/accept/`,
        {
          method: "POST",
          token,
          body: {
            share_back: choice.enabled,
            share_back_preset: choice.preset
          }
        }
      );
      setUrlInvitePreview(null);
      if (inviteQueryToken) router.replace("/family");
      await loadAll(token);
      setTab("circle");
      setOpenInitialSubTab("overview");
      setOpenMembershipId(res.membership_id);
      flashNotice(
        res.is_mutual
          ? "Mutual care sharing is now active! Both of you can see each other's shared health."
          : "Invitation accepted! You can now view what was shared with you."
      );
    } catch (err) {
      setError(extractApiError(err, "Could not accept invitation."));
    } finally {
      setInviteActionLoading("");
    }
  }

  async function handleDeclineInvite(inviteToken: string) {
    if (!token) return;
    setInviteActionLoading(inviteToken);
    setError("");
    try {
      await apiJson(`/family-care/invitations/${encodeURIComponent(inviteToken)}/decline/`, {
        method: "POST",
        token
      });
      setUrlInvitePreview(null);
      if (inviteQueryToken) router.replace("/family");
      await loadAll(token);
      flashNotice("Invitation declined.");
    } catch (err) {
      setError(extractApiError(err, "Could not decline invitation."));
    } finally {
      setInviteActionLoading("");
    }
  }

  async function handleConfirmShareBack() {
    if (!token || !shareBackTarget) return;
    setSavingShareBack(true);
    setError("");
    try {
      await apiJson(`/family-care/shared-with-me/${shareBackTarget.membershipId}/share-back/`, {
        method: "POST",
        token,
        body: { preset: shareBackPreset }
      });
      setShareBackTarget(null);
      await loadAll(token);
      flashNotice(`Mutual health sharing enabled with ${shareBackTarget.name}!`);
    } catch (err) {
      setError(extractApiError(err, "Could not enable mutual sharing."));
    } finally {
      setSavingShareBack(false);
    }
  }

  async function handleSaveCircle(event: FormEvent) {
    event.preventDefault();
    if (!token || !circleName.trim()) return;
    setSavingCircle(true);
    setError("");
    try {
      if (editingCircle) {
        await apiJson<FamilyCircle>(`/family-care/circles/${editingCircle.id}/`, {
          method: "PATCH",
          token,
          body: { name: circleName.trim(), description: circleDesc.trim() }
        });
        flashNotice("Care circle updated.");
      } else {
        const created = await apiJson<FamilyCircle>("/family-care/circles/", {
          method: "POST",
          token,
          body: { name: circleName.trim(), description: circleDesc.trim() }
        });
        setSelectedCircleId(created.id);
        flashNotice(`Created "${created.name}".`);
      }
      setCircleModalOpen(false);
      setEditingCircle(null);
      await loadAll(token);
    } catch (err) {
      setError(extractApiError(err, "Could not save care circle."));
    } finally {
      setSavingCircle(false);
    }
  }

  async function handleArchiveCircle() {
    if (!token || !archiveCircleTarget) return;
    setError("");
    try {
      await apiJson(`/family-care/circles/${archiveCircleTarget.id}/archive/`, {
        method: "POST",
        token
      });
      setArchiveCircleTarget(null);
      await loadAll(token);
      flashNotice("Care circle archived.");
    } catch (err) {
      setError(extractApiError(err, "Could not archive care circle."));
    }
  }

  async function handleOpenInviteModal() {
    if (!token) return;
    setInviteName("");
    setInviteEmail("");
    setInviteRole("caregiver");
    setInvitePerms(PERMISSION_META.map((p) => p.key));
    setInviteRequestMutual(true);
    setInviteModalOpen(true);
  }

  async function handleInviteMember(event: FormEvent) {
    event.preventDefault();
    if (!token || !inviteName.trim()) return;
    setSendingInvite(true);
    setError("");
    try {
      let targetCircleId = activeCircle?.id;
      if (!targetCircleId) {
        const created = await apiJson<FamilyCircle>("/family-care/circles/", {
          method: "POST",
          token,
          body: { name: "My Care Circle", description: "Trusted loved ones sharing health updates." }
        });
        targetCircleId = created.id;
      }
      const invitation = await apiJson<{ token: string; invite_path: string }>(
        `/family-care/circles/${targetCircleId}/invite/`,
        {
          method: "POST",
          token,
          body: {
            display_name: inviteName.trim(),
            email: inviteEmail.trim(),
            role: inviteRole,
            expires_in_days: 14,
            permissions: invitePerms,
            request_mutual: inviteRequestMutual
          }
        }
      );
      setInviteModalOpen(false);
      await loadAll(token);
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${invitation.invite_path}`
          : invitation.invite_path;
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      flashNotice("Invitation sent and link copied! Share it with your loved one.");
    } catch (err) {
      setError(extractApiError(err, "Could not send invitation."));
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleResendInvite(member: OutgoingGrant) {
    if (!token) return;
    setResendingFor(member.id);
    setError("");
    try {
      const invitation = await apiJson<{ invite_path: string }>(
        `/family-care/circles/${member.circle_id}/members/${member.id}/resend/`,
        { method: "POST", token }
      );
      await loadAll(token);
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${invitation.invite_path}`
          : invitation.invite_path;
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      flashNotice(`Fresh invite link copied for ${member.display_name}.`);
    } catch (err) {
      setError(extractApiError(err, "Could not refresh invitation link."));
    } finally {
      setResendingFor(null);
    }
  }

  async function handleTogglePermission(
    member: OutgoingGrant,
    permission: PermissionKey,
    nextAllowed: boolean
  ) {
    if (!token) return;
    const key = `${member.id}:${permission}`;
    setTogglingKey(key);
    setError("");
    try {
      await apiJson(
        `/family-care/circles/${member.circle_id}/members/${member.id}/permissions/`,
        {
          method: "POST",
          token,
          body: { permission, is_allowed: nextAllowed, expires_in_days: nextAllowed ? presetExpiryDays : null }
        }
      );
      await Promise.all([
        loadAll(token),
        activeCircle ? loadAudit(token, activeCircle.id, auditCategory) : Promise.resolve()
      ]);
      flashNotice(`${nextAllowed ? "Enabled" : "Hidden"} ${permission.replaceAll("_", " ")} for ${member.display_name}.`);
    } catch (err) {
      setError(extractApiError(err, "Could not update permission."));
    } finally {
      setTogglingKey("");
    }
  }

  async function handleApplyPreset(member: OutgoingGrant, preset: PresetKey) {
    if (!token) return;
    setApplyingPresetFor(member.id);
    setError("");
    try {
      await apiJson(
        `/family-care/circles/${member.circle_id}/members/${member.id}/apply-preset/`,
        {
          method: "POST",
          token,
          body: { preset, expires_in_days: preset === "pause_all" ? null : presetExpiryDays }
        }
      );
      await Promise.all([
        loadAll(token),
        activeCircle ? loadAudit(token, activeCircle.id, auditCategory) : Promise.resolve()
      ]);
      flashNotice(
        preset === "pause_all"
          ? `Paused all sharing for ${member.display_name}.`
          : `Applied "${preset.replaceAll("_", " ")}" preset to ${member.display_name}.`
      );
    } catch (err) {
      setError(extractApiError(err, "Could not apply permission preset."));
    } finally {
      setApplyingPresetFor(null);
    }
  }

  async function handleRevokeMember() {
    if (!token || !revokeMemberTarget) return;
    setError("");
    try {
      await apiJson(
        `/family-care/circles/${revokeMemberTarget.circle_id}/members/${revokeMemberTarget.id}/revoke/`,
        { method: "POST", token }
      );
      setRevokeMemberTarget(null);
      await loadAll(token);
      flashNotice("Access revoked immediately.");
    } catch (err) {
      setError(extractApiError(err, "Could not revoke member."));
    }
  }

  async function handleLeaveCircle() {
    if (!token || !leaveTarget) return;
    setError("");
    try {
      await apiJson(`/family-care/shared-with-me/${leaveTarget.membership_id}/leave/`, {
        method: "POST",
        token
      });
      setLeaveTarget(null);
      setOpenMembershipId(null);
      await loadAll(token);
      flashNotice("You have left this care circle.");
    } catch (err) {
      setError(extractApiError(err, "Could not leave care circle."));
    }
  }

  async function handleGenerateSummary() {
    if (!token) return;
    setGeneratingSummary(true);
    setError("");
    try {
      const created = await apiJson<DoctorSummary>("/family-care/doctor-summaries/", {
        method: "POST",
        token,
        body: {}
      });
      setSummaries((prev) => [created, ...prev]);
      setSelectedSummaryId(created.id);
      flashNotice("Fresh doctor summary generated.");
    } catch (err) {
      setError(extractApiError(err, "Could not generate doctor summary."));
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function handleCreateEmergencyShare() {
    if (!token) return;
    setCreatingShare(true);
    setError("");
    try {
      const created = await apiJson<EmergencyShare>("/family-care/emergency-shares/", {
        method: "POST",
        token,
        body: { expires_in_hours: shareHours, label: shareLabel.trim() || "Emergency profile" }
      });
      setEmergencyShares((prev) => [created, ...prev]);
      flashNotice("Scannable emergency card is ready.");
    } catch (err) {
      setError(extractApiError(err, "Could not create emergency card."));
    } finally {
      setCreatingShare(false);
    }
  }

  async function handleRevokeShare() {
    if (!token || !revokeShareTarget) return;
    setError("");
    try {
      const updated = await apiJson<EmergencyShare>(
        `/family-care/emergency-shares/${encodeURIComponent(revokeShareTarget.token)}/revoke/`,
        { method: "POST", token }
      );
      setEmergencyShares((prev) => prev.map((s) => (s.token === updated.token ? updated : s)));
      setRevokeShareTarget(null);
      flashNotice("Emergency link revoked.");
    } catch (err) {
      setError(extractApiError(err, "Could not revoke emergency card."));
    }
  }

  if (!isReady || loading) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <LoadingState title="Loading Family & Care Sharing..." />
      </div>
    );
  }

  if (!token || !user) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <UnauthorizedState />
      </div>
    );
  }

  const activeShares = emergencyShares.filter((s) => s.is_active && !s.is_expired);
  const pastShares = emergencyShares.filter((s) => !s.is_active || s.is_expired);
  const mutualCount = connections.filter((c) => c.direction === "mutual").length;
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const summarySpeakText = activeSummary
    ? [
        activeSummary.summary_payload.narrative?.executive_brief ?? "",
        ...(activeSummary.summary_payload.narrative?.priority_findings ?? []),
        activeSummary.summary_payload.narrative?.active_medication_review ?? "",
        activeSummary.summary_payload.narrative?.daily_progress_note ?? "",
        activeSummary.questions_for_doctor.length
          ? `Questions for your doctor: ${activeSummary.questions_for_doctor.join(". ")}`
          : ""
      ]
        .filter(Boolean)
        .join(" ")
    : "";

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    { key: "circle", label: "My Circle", count: connections.length },
    { key: "summary", label: "My Doctor Summary", count: summaries.length },
    { key: "emergency", label: "My Emergency Card", count: activeShares.length }
  ];

  function renderInviteBanner(inv: {
    token: string;
    invited_by_name: string;
    circle_name: string;
    role: RoleKey;
    request_mutual?: boolean;
    subtitle: string;
    tone: "blue" | "emerald";
  }) {
    const choice = getShareBackChoice(inv.token);
    const isBlue = inv.tone === "blue";
    return (
      <section
        key={inv.token}
        className={cn(
          "space-y-3 rounded-3xl border p-5 shadow-sm print:hidden",
          isBlue ? "border-blue-200 bg-blue-50/70" : "border-emerald-200 bg-emerald-50/60"
        )}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-white",
                isBlue ? "bg-claro-blue" : "bg-emerald-600"
              )}
            >
              <Mail className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">
                  {inv.invited_by_name} invited you to &ldquo;{inv.circle_name}&rdquo;
                </p>
                {inv.request_mutual ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-claro-blue ring-1 ring-blue-200">
                    <ArrowLeftRight className="h-3 w-3" aria-hidden />
                    Mutual sharing requested
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{inv.subtitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              type="button"
              disabled={inviteActionLoading === inv.token}
              onClick={() => void handleDeclineInvite(inv.token)}
            >
              Decline
            </button>
            <button
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white",
                isBlue ? "bg-claro-blue hover:bg-blue-700" : "bg-emerald-600 hover:bg-emerald-700"
              )}
              type="button"
              disabled={inviteActionLoading === inv.token}
              onClick={() => void handleAcceptInvite(inv.token)}
            >
              {inviteActionLoading === inv.token ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Check className="h-4 w-4" aria-hidden />
              )}
              Accept
            </button>
          </div>
        </div>

        {/* Opt-in Mutual Sharing Consent */}
        <div className="rounded-2xl border border-white/80 bg-white/80 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={choice.enabled}
              onChange={(e) => updateShareBackChoice(inv.token, { enabled: e.target.checked })}
              className="h-4 w-4 rounded accent-claro-blue"
            />
            Also share my health with {inv.invited_by_name} (mutual two-way connection)
          </label>
          {choice.enabled ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5 pl-6">
              {SHARE_BACK_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => updateShareBackChoice(inv.token, { preset: p.key })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[11px] font-semibold transition",
                    choice.preset === p.key
                      ? "border-claro-blue bg-claro-blue text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8 print:max-w-none print:p-0">
      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-claro-mint">
            Connected Care
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Family & Care Sharing
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600">
            Connect with loved ones for two-way health sharing, instant AI answers, full report analysis, and a scannable emergency card.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
            type="button"
            onClick={() => void handleOpenInviteModal()}
          >
            <UserPlus className="h-4 w-4" aria-hidden />
            Invite Loved One
          </button>
        </div>
      </header>

      <div className="print:hidden">
        {error ? <InlineValidation>{error}</InlineValidation> : null}
        {notice ? <SuccessLine>{notice}</SuccessLine> : null}
      </div>

      {/* Incoming Invite Banners */}
      {urlInvitePreview
        ? renderInviteBanner({
            token: urlInvitePreview.token,
            invited_by_name: urlInvitePreview.invited_by_name,
            circle_name: urlInvitePreview.circle_name,
            role: urlInvitePreview.role,
            request_mutual: urlInvitePreview.request_mutual,
            subtitle: `Role: ${ROLE_LABELS[urlInvitePreview.role]} · Access to: ${
              urlInvitePreview.allowed_permissions.map((p) => p.replaceAll("_", " ")).join(", ") || "Emergency info"
            }`,
            tone: "blue"
          })
        : null}

      {pendingInvites
        .filter((inv) => inv.token !== urlInvitePreview?.token)
        .map((inv) =>
          renderInviteBanner({
            token: inv.token,
            invited_by_name: inv.invited_by_name,
            circle_name: inv.circle_name,
            role: inv.membership.role,
            request_mutual: inv.request_mutual,
            subtitle: `Role: ${ROLE_LABELS[inv.membership.role]} · Expires ${formatLocalDate(inv.expires_at)}`,
            tone: "emerald"
          })
        )}

      {/* Simplified 3 Top-Level Tabs */}
      <nav
        className="flex gap-6 overflow-x-auto border-b border-slate-200 print:hidden"
        role="tablist"
        aria-label="Family care sections"
      >
        {tabs.map((item) => {
          const isActive = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(item.key)}
              className={cn(
                "relative flex shrink-0 items-center gap-2 whitespace-nowrap pb-3 text-sm font-semibold transition",
                isActive ? "text-claro-blue" : "text-slate-500 hover:text-slate-800"
              )}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && item.count > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    isActive ? "bg-blue-50 text-claro-blue" : "bg-slate-100 text-slate-600"
                  )}
                >
                  {item.count}
                </span>
              ) : null}
              {isActive ? (
                <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-claro-blue" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: UNIFIED MY CIRCLE */}
      {tab === "circle" ? (
        openMembershipId && token ? (
          <SharedPersonView
            membershipId={openMembershipId}
            token={token}
            isMutual={openConnection?.direction === "mutual"}
            initialSubTab={openInitialSubTab}
            switchOptions={switchOptions}
            onSwitchPerson={(nextId) => {
              setOpenInitialSubTab("overview");
              setOpenMembershipId(nextId);
            }}
            onBack={() => setOpenMembershipId(null)}
            onShareBack={
              openConnection && openConnection.direction === "incoming"
                ? () => {
                    setShareBackPreset("full_family");
                    setShareBackTarget({
                      membershipId: openMembershipId,
                      name: openConnection.other_name
                    });
                  }
                : undefined
            }
            onLeave={(overview) => setLeaveTarget(overview)}
          />
        ) : (
          <div className="space-y-5">
            {/* Compact Status Strip */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                  <ArrowLeftRight className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-lg font-bold leading-tight text-slate-900">{mutualCount}</p>
                  <p className="text-[11px] text-slate-500">Mutual two-way</p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-50 text-claro-blue">
                  <Users className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-lg font-bold leading-tight text-slate-900">
                    {connections.filter((c) => c.their_grant_to_me).length}
                  </p>
                  <p className="text-[11px] text-slate-500">People you can view</p>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-700">
                  <Eye className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-lg font-bold leading-tight text-slate-900">
                    {connections.filter((c) => c.my_grant_to_them?.status === "active").length}
                  </p>
                  <p className="text-[11px] text-slate-500">People viewing you</p>
                </div>
              </div>
            </div>

            {/* Unified Connected People Cards */}
            {connections.length ? (
              <div className="space-y-3">
                {connections.map((conn) => {
                  const myGrant = conn.my_grant_to_them;
                  const theirGrant = conn.their_grant_to_me;
                  const isExpanded = expandedKey === conn.connection_key;
                  const grantMap = new Map(
                    (myGrant?.permission_grants ?? []).map((g) => [g.permission, g])
                  );
                  const allowedByMeCount = PERMISSION_META.filter((p) => {
                    const g = grantMap.get(p.key);
                    if (!g || !g.is_allowed) return false;
                    return !g.expires_at || new Date(g.expires_at) > new Date();
                  }).length;
                  const fullInviteUrl = myGrant?.invite_path ? `${origin}${myGrant.invite_path}` : "";
                  const isRevokedOnly = myGrant?.status === "revoked" && !theirGrant;

                  return (
                    <article
                      key={conn.connection_key}
                      className={cn(
                        "rounded-3xl border bg-white p-5 shadow-sm transition",
                        isRevokedOnly ? "border-slate-200/60 opacity-65" : "border-slate-200/80"
                      )}
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-start gap-3.5">
                          <div
                            className={cn(
                              "grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-sm font-bold",
                              conn.direction === "mutual"
                                ? "bg-emerald-100 text-emerald-800"
                                : theirGrant
                                  ? "bg-blue-50 text-claro-blue"
                                  : "bg-slate-100 text-slate-700"
                            )}
                          >
                            {initials(conn.other_name)}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-semibold text-slate-900">
                                {conn.other_name}
                              </h3>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1",
                                  conn.direction === "mutual"
                                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                    : conn.direction === "incoming"
                                      ? "bg-blue-50 text-claro-blue ring-blue-200"
                                      : "bg-slate-100 text-slate-700 ring-slate-200"
                                )}
                              >
                                {conn.direction === "mutual" ? (
                                  <>
                                    <ArrowLeftRight className="h-3 w-3" aria-hidden />
                                    Mutual
                                  </>
                                ) : conn.direction === "incoming" ? (
                                  "← Shared with you"
                                ) : (
                                  "→ Shared by you"
                                )}
                              </span>
                              {myGrant?.status === "invited" ? (
                                <span
                                  className={cn(
                                    "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1",
                                    myGrant.invitation_expired
                                      ? "bg-rose-50 text-rose-700 ring-rose-200"
                                      : statusPillClasses("invited")
                                  )}
                                >
                                  {myGrant.invitation_expired ? "Link expired" : "Invite pending"}
                                </span>
                              ) : null}
                              {conn.blood_group ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                  <Droplets className="h-3 w-3" aria-hidden />
                                  {conn.blood_group}
                                </span>
                              ) : null}
                              {conn.urgent_alert_count > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                                  <AlertTriangle className="h-3 w-3" aria-hidden />
                                  {conn.urgent_alert_count} alert{conn.urgent_alert_count > 1 ? "s" : ""}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-xs text-slate-500">
                              {theirGrant
                                ? `They share ${theirGrant.allowed_permissions.length}/8 areas${
                                    theirGrant.latest_health_score !== null
                                      ? ` · Score ${theirGrant.latest_health_score}/100`
                                      : ""
                                  }`
                                : conn.other_email || "Awaiting acceptance"}
                              {myGrant && myGrant.status !== "revoked"
                                ? ` · You share ${allowedByMeCount}/8 areas${
                                    myGrant.last_viewed_at
                                      ? ` · Last viewed ${formatLocalDate(myGrant.last_viewed_at)}`
                                      : ""
                                  }`
                                : ""}
                            </p>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-2">
                          {theirGrant ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenInitialSubTab("ai");
                                  setOpenMembershipId(theirGrant.membership_id);
                                }}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
                              >
                                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                                Ask AI
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenInitialSubTab("overview");
                                  setOpenMembershipId(theirGrant.membership_id);
                                }}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-claro-blue hover:bg-blue-100"
                              >
                                View Health
                              </button>
                            </>
                          ) : null}

                          {conn.direction === "incoming" && theirGrant ? (
                            <button
                              type="button"
                              onClick={() => {
                                setShareBackPreset("full_family");
                                setShareBackTarget({
                                  membershipId: theirGrant.membership_id,
                                  name: conn.other_name
                                });
                              }}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                              Share Back
                            </button>
                          ) : null}

                          {myGrant && myGrant.status === "invited" && fullInviteUrl && !myGrant.invitation_expired ? (
                            <button
                              type="button"
                              onClick={() => void copyText(`inv-${myGrant.id}`, fullInviteUrl, "Invite link")}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              {copiedId === `inv-${myGrant.id}` ? (
                                <Check className="h-3.5 w-3.5" aria-hidden />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden />
                              )}
                              Copy Link
                            </button>
                          ) : null}

                          {myGrant && myGrant.status === "invited" ? (
                            <button
                              type="button"
                              disabled={resendingFor === myGrant.id}
                              onClick={() => void handleResendInvite(myGrant)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                              Refresh Link
                            </button>
                          ) : null}

                          {myGrant && myGrant.status !== "revoked" ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setExpandedKey(isExpanded ? null : conn.connection_key)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Lock className="h-3.5 w-3.5" aria-hidden />
                                Privacy
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRevokeMemberTarget(myGrant)}
                                className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                aria-label={`Remove ${conn.other_name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            </>
                          ) : myGrant && myGrant.status === "revoked" ? (
                            <button
                              type="button"
                              disabled={resendingFor === myGrant.id}
                              onClick={() => void handleResendInvite(myGrant)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                              Re-invite
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {/* Expandable Outgoing Privacy Controls */}
                      {isExpanded && myGrant && myGrant.status !== "revoked" ? (
                        <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                          <div className="flex flex-col gap-3 rounded-2xl bg-slate-50 p-3.5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                Quick presets:
                              </span>
                              {PRESET_OPTIONS.map((preset) => (
                                <button
                                  key={preset.key}
                                  type="button"
                                  disabled={applyingPresetFor === myGrant.id}
                                  onClick={() => void handleApplyPreset(myGrant, preset.key)}
                                  className={cn(
                                    "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50",
                                    preset.tone === "danger"
                                      ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                                      : "border-slate-200 bg-white text-slate-700 hover:border-claro-blue hover:text-claro-blue"
                                  )}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                Duration:
                              </span>
                              {EXPIRY_OPTIONS.map((opt) => (
                                <button
                                  key={String(opt.days)}
                                  type="button"
                                  onClick={() => setPresetExpiryDays(opt.days)}
                                  className={cn(
                                    "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                                    presetExpiryDays === opt.days
                                      ? "border-claro-blue bg-claro-blue text-white"
                                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {PERMISSION_META.map((perm) => {
                              const grant = grantMap.get(perm.key);
                              const isExpiredGrant =
                                grant?.expires_at && new Date(grant.expires_at) <= new Date();
                              const enabled = Boolean(grant?.is_allowed && !isExpiredGrant);
                              const busy = togglingKey === `${myGrant.id}:${perm.key}`;
                              return (
                                <button
                                  key={perm.key}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleTogglePermission(myGrant, perm.key, !enabled)}
                                  className={cn(
                                    "flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition",
                                    enabled
                                      ? "border-emerald-200 bg-emerald-50/40"
                                      : "border-slate-200/80 bg-slate-50/50 hover:bg-slate-50"
                                  )}
                                >
                                  <div>
                                    <p className="text-xs font-semibold text-slate-900">{perm.label}</p>
                                    <p className="text-[11px] text-slate-500">{perm.description}</p>
                                    {enabled && grant?.expires_at ? (
                                      <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                                        <Clock className="h-3 w-3" aria-hidden />
                                        Until {formatLocalDate(grant.expires_at)}
                                      </p>
                                    ) : null}
                                  </div>
                                  <span
                                    className={cn(
                                      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
                                      enabled ? "bg-emerald-600" : "bg-slate-300"
                                    )}
                                    aria-hidden
                                  >
                                    <span
                                      className={cn(
                                        "inline-block h-4 w-4 transform rounded-full bg-white shadow transition",
                                        enabled ? "translate-x-6" : "translate-x-1"
                                      )}
                                    />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-sm">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                  <Users className="h-7 w-7" aria-hidden />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-slate-900">
                  Start your Care Circle
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-slate-600">
                  Invite a loved one to connect two ways. You&rsquo;ll each control your own privacy toggles and be able to ask AI for instant summaries.
                </p>
                <button
                  className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                  type="button"
                  onClick={() => void handleOpenInviteModal()}
                >
                  <UserPlus className="h-4 w-4" aria-hidden />
                  Invite Loved One
                </button>
              </div>
            )}

            {/* Collapsible Circle Settings & Audit Log */}
            {activeCircle ? (
              <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => setAuditOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-5 py-4 text-left"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <History className="h-4 w-4 text-slate-500" aria-hidden />
                    Circle Settings & Activity Log
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {auditEvents.length}
                    </span>
                  </span>
                  {auditOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" aria-hidden />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
                  )}
                </button>
                {auditOpen ? (
                  <div className="space-y-4 border-t border-slate-100 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{activeCircle.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {activeCircle.description || "Private care circle controlled by you."}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCircle(null);
                            setCircleName("");
                            setCircleDesc("");
                            setCircleModalOpen(true);
                          }}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden />
                          New Circle
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCircle(activeCircle);
                            setCircleName(activeCircle.name);
                            setCircleDesc(activeCircle.description || "");
                            setCircleModalOpen(true);
                          }}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchiveCircleTarget(activeCircle)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700"
                        >
                          <Archive className="h-3.5 w-3.5" aria-hidden />
                          Archive
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(["all", "views", "ai", "permissions", "invites"] as AuditCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAuditCategory(cat)}
                          className={cn(
                            "rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide transition",
                            auditCategory === cat
                              ? "bg-claro-blue text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          )}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    {auditEvents.length ? (
                      <ul className="divide-y divide-slate-100">
                        {auditEvents.slice(0, 20).map((ev) => (
                          <li
                            key={ev.id}
                            className="flex flex-col gap-0.5 py-2.5 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="text-slate-700">{ev.summary || ev.action}</span>
                            <span className="text-xs text-slate-400">{formatDateTime(ev.created_at)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">No matching activity yet.</p>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {/* TAB 2: MY DOCTOR SUMMARY */}
      {tab === "summary" ? (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between print:hidden">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">AI Pre-Visit Doctor Summary</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                Combines your current lab reports, active vs past medicines, allergies, and weekly daily progress.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeSummary ? (
                <>
                  <ReadAloudButton text={summarySpeakText} />
                  <CopyQuestionsButton questions={activeSummary.questions_for_doctor} label="Copy Questions" />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden />
                    Print
                  </button>
                </>
              ) : null}
              <button
                type="button"
                disabled={generatingSummary}
                onClick={() => void handleGenerateSummary()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
              >
                {generatingSummary ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden />
                )}
                {generatingSummary ? "Generating..." : "Generate AI Summary"}
              </button>
            </div>
          </div>

          {summaries.length > 1 ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              {summaries.slice(0, 6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSummaryId(s.id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold transition",
                    activeSummary?.id === s.id
                      ? "border-claro-blue bg-blue-50 text-claro-blue"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {formatLocalDate(s.generated_at)}
                </button>
              ))}
            </div>
          ) : null}

          {activeSummary ? (
            <article className="space-y-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8 print:rounded-none print:border-0 print:shadow-none">
              <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-xl font-semibold text-slate-900">{activeSummary.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Generated {formatDateTime(activeSummary.generated_at)} · Educational brief, not a diagnosis
                  </p>
                </div>
                {activeSummary.summary_payload.patient_identity?.blood_group ? (
                  <span className="inline-flex w-fit items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                    <Droplets className="h-3.5 w-3.5" aria-hidden />
                    Blood {activeSummary.summary_payload.patient_identity.blood_group}
                  </span>
                ) : null}
              </div>

              {activeSummary.summary_payload.narrative?.executive_brief ? (
                <div className="rounded-2xl bg-blue-50/60 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-claro-blue">
                    Executive Brief
                  </p>
                  <p className="mt-1.5 text-sm leading-6 text-slate-800">
                    {activeSummary.summary_payload.narrative.executive_brief}
                  </p>
                </div>
              ) : null}

              {(activeSummary.summary_payload.allergies?.length ||
                activeSummary.summary_payload.mismatch_flags?.length) ? (
                <div className="space-y-2">
                  {activeSummary.summary_payload.allergies?.length ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-900">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                      <strong className="uppercase">Allergies:</strong>
                      {activeSummary.summary_payload.allergies.map((a, idx) => (
                        <span key={`${a.name}-${idx}`} className="font-semibold">
                          {a.name}{a.severity ? ` (${a.severity})` : ""}
                          {idx < (activeSummary.summary_payload.allergies?.length ?? 0) - 1 ? "," : ""}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {activeSummary.summary_payload.mismatch_flags?.map((flag) => (
                    <div
                      key={flag}
                      className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs font-medium text-amber-900"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                      {humanizeFlag(flag)}
                    </div>
                  ))}
                </div>
              ) : null}

              {activeSummary.summary_payload.narrative?.priority_findings?.length ? (
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">Priority Findings</h4>
                  <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-700">
                    {activeSummary.summary_payload.narrative.priority_findings.map((finding, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-claro-blue" />
                        <span>{finding}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                    Active Medicines ({activeSummary.summary_payload.active_medicines?.length ?? 0})
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-slate-800">
                    {(activeSummary.summary_payload.active_medicines ?? []).map((m, idx) => (
                      <li key={idx}>
                        <strong>{m.brand_name}</strong>{" "}
                        {m.strength ? <span className="text-slate-500">{m.strength}</span> : null}
                      </li>
                    ))}
                    {!(activeSummary.summary_payload.active_medicines ?? []).length ? (
                      <li className="text-xs text-slate-500">None currently active.</li>
                    ) : null}
                  </ul>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Daily Progress & Context
                  </p>
                  <p className="mt-1.5 text-sm leading-6 text-slate-700">
                    {activeSummary.summary_payload.narrative?.daily_progress_note ||
                      "No recent daily-health trends recorded yet."}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-5">
                <h4 className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <Stethoscope className="h-4 w-4 text-emerald-700" aria-hidden />
                  Questions to Ask Your Doctor
                </h4>
                <ol className="mt-3 space-y-2 text-sm text-slate-800">
                  {activeSummary.questions_for_doctor.map((q, idx) => (
                    <li key={idx} className="flex gap-2.5">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className="leading-6">{q}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </article>
          ) : (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-sm">
              <Stethoscope className="mx-auto h-10 w-10 text-claro-blue" aria-hidden />
              <h3 className="mt-3 text-lg font-semibold text-slate-900">Ready for your next appointment</h3>
              <button
                type="button"
                disabled={generatingSummary}
                onClick={() => void handleGenerateSummary()}
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Sparkles className="h-4 w-4" aria-hidden />
                Generate AI Summary
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: MY EMERGENCY CARD */}
      {tab === "emergency" ? (
        <div className="space-y-6">
          {emergencyPreview ? (
            <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm print:hidden">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-rose-600">
                    Live Emergency Preview
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
                    What first responders will see when scanning your QR code
                  </h2>
                </div>
                <Link href="/profile" className="text-xs font-semibold text-claro-blue hover:underline">
                  Edit emergency info in Profile →
                </Link>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-rose-600">Blood Group</p>
                  <p className="mt-1 text-xl font-bold text-rose-900">
                    {emergencyPreview.blood_group || "Not set"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Allergies</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {emergencyPreview.allergies?.length
                      ? emergencyPreview.allergies.map((a) => a.name).join(", ")
                      : "None listed"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Active Medicines</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {emergencyPreview.current_medicines?.length
                      ? `${emergencyPreview.current_medicines.length} active`
                      : "None active"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Contacts</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {emergencyPreview.emergency_contacts?.length
                      ? emergencyPreview.emergency_contacts.map((c) => c.name).join(", ")
                      : "None added"}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-600">Card Label</label>
                  <input
                    className="mt-1.5 min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
                    value={shareLabel}
                    onChange={(e) => setShareLabel(e.target.value)}
                  />
                </div>
                <div>
                  <span className="block text-xs font-semibold text-slate-600">Expires After</span>
                  <div className="mt-1.5 flex gap-1.5">
                    {DURATION_OPTIONS.map((opt) => (
                      <button
                        key={opt.hours}
                        type="button"
                        onClick={() => setShareHours(opt.hours)}
                        className={cn(
                          "min-h-10 rounded-xl border px-3 text-xs font-semibold transition",
                          shareHours === opt.hours
                            ? "border-rose-600 bg-rose-600 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={creatingShare}
                  onClick={() => void handleCreateEmergencyShare()}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {creatingShare ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <QrCode className="h-4 w-4" aria-hidden />
                  )}
                  Generate QR Card
                </button>
              </div>
            </section>
          ) : null}

          {activeShares.length ? (
            <div className="space-y-4">
              {activeShares.map((share) => {
                const publicPath = share.qr_payload?.public_path || `/emergency/${share.token}`;
                const fullPublicUrl = `${origin}${publicPath}`;
                const safeFile = share.label.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "emergency-qr";
                return (
                  <article
                    key={share.token}
                    className="flex flex-col gap-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:flex-row sm:items-center print:border-2 print:shadow-none"
                  >
                    <div className="mx-auto shrink-0 sm:mx-0">
                      <EmergencyQrCode
                        url={fullPublicUrl}
                        size={164}
                        showDownload
                        downloadFilename={`medclaro-${safeFile}.png`}
                      />
                    </div>
                    <div className="flex-1 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold text-slate-900">{share.label}</h3>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          Active & Scannable
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Expires {formatDateTime(share.expires_at)} ·{" "}
                        {share.last_accessed_at ? `Last scanned ${formatDateTime(share.last_accessed_at)}` : "Not scanned yet"}
                      </p>
                      <p className="break-all rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        {fullPublicUrl}
                      </p>
                      <div className="flex flex-wrap gap-2 print:hidden">
                        <button
                          type="button"
                          onClick={() => void copyText(`em-${share.token}`, fullPublicUrl, "Emergency link")}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden />
                          Copy Link
                        </button>
                        <a
                          href={publicPath}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-claro-blue"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          Open Card
                        </a>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden />
                          Print
                        </button>
                        <button
                          type="button"
                          onClick={() => setRevokeShareTarget(share)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden />
                          Revoke
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-8 text-center print:hidden">
              <QrCode className="mx-auto h-8 w-8 text-slate-400" aria-hidden />
              <p className="mt-2 text-sm font-semibold text-slate-800">No active emergency QR cards yet</p>
            </div>
          )}

          {pastShares.length ? (
            <details className="rounded-3xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm print:hidden">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-500">
                Past / Revoked Emergency Cards ({pastShares.length})
              </summary>
              <ul className="mt-3 divide-y divide-slate-100">
                {pastShares.map((s) => (
                  <li key={s.token} className="flex items-center justify-between py-2 text-xs text-slate-500">
                    <span>{s.label}</span>
                    <span>{!s.is_active ? "Revoked" : "Expired"} · {formatLocalDate(s.expires_at)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}

      {/* MODALS */}
      <Modal
        title={editingCircle ? "Edit Care Circle" : "Create a Care Circle"}
        open={circleModalOpen}
        onClose={() => setCircleModalOpen(false)}
      >
        <form className="space-y-4" onSubmit={(e) => void handleSaveCircle(e)}>
          <FormField label="Circle Name">
            <input
              className="min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              value={circleName}
              onChange={(e) => setCircleName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Short Description (optional)">
            <textarea
              className="min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              value={circleDesc}
              onChange={(e) => setCircleDesc(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCircleModalOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCircle}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {savingCircle ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {editingCircle ? "Save Changes" : "Create Circle"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title="Invite a Loved One"
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
      >
        <form className="space-y-4" onSubmit={(e) => void handleInviteMember(e)}>
          <FormField label="Name">
            <input
              className="min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              placeholder="e.g., Priya Sharma"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              required
            />
          </FormField>
          <FormField
            label="Email"
            hint="If they already use MedClaro with this email, the invite appears automatically inside their app."
          >
            <input
              type="email"
              className="min-h-11 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              placeholder="lovedone@example.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
          </FormField>
          <FormField label="Role">
            <select
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              value={inviteRole}
              onChange={(e) => {
                const next = e.target.value as Exclude<RoleKey, "owner">;
                setInviteRole(next);
                setInvitePerms(ROLE_DEFAULT_PREVIEW[next]);
              }}
            >
              <option value="parent">Parent</option>
              <option value="child">Child</option>
              <option value="caregiver">Caregiver / Partner</option>
              <option value="doctor">Doctor</option>
              <option value="emergency_contact">Emergency Contact</option>
            </select>
          </FormField>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-blue-200 bg-blue-50/50 px-3.5 py-2.5 text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={inviteRequestMutual}
              onChange={(e) => setInviteRequestMutual(e.target.checked)}
              className="h-4 w-4 rounded accent-claro-blue"
            />
            Ask them to share their health back with me (mutual two-way circle)
          </label>

          <div className="rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-700">What you&rsquo;ll share (toggle anytime):</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PERMISSION_META.map((perm) => {
                const active = invitePerms.includes(perm.key);
                return (
                  <button
                    key={perm.key}
                    type="button"
                    onClick={() =>
                      setInvitePerms((prev) =>
                        prev.includes(perm.key) ? prev.filter((p) => p !== perm.key) : [...prev, perm.key]
                      )
                    }
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                      active
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                    )}
                  >
                    {active ? "✓ " : ""}
                    {perm.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setInviteModalOpen(false)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sendingInvite}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {sendingInvite ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Send & Copy Invite Link
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={`Share your health with ${shareBackTarget?.name ?? ""}`}
        open={Boolean(shareBackTarget)}
        onClose={() => setShareBackTarget(null)}
      >
        <div className="space-y-3">
          <p className="text-xs leading-5 text-slate-600">
            Turn this into a two-way mutual connection. You can adjust individual toggles or pause sharing anytime.
          </p>
          {SHARE_BACK_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => setShareBackPreset(preset.key)}
              className={cn(
                "flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition",
                shareBackPreset === preset.key
                  ? "border-emerald-500 bg-emerald-50/70"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              )}
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">{preset.label}</p>
                <p className="text-xs text-slate-500">{preset.note}</p>
              </div>
              {shareBackPreset === preset.key ? (
                <Check className="h-4 w-4 text-emerald-600" aria-hidden />
              ) : null}
            </button>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShareBackTarget(null)}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingShareBack}
              onClick={() => void handleConfirmShareBack()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              {savingShareBack ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Enable Mutual Sharing
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeMemberTarget)}
        title="Remove member access?"
        message={`Remove ${revokeMemberTarget?.display_name ?? "this member"} from your Care Circle? Their permissions will be turned off immediately.`}
        confirmLabel="Remove Access"
        onCancel={() => setRevokeMemberTarget(null)}
        onConfirm={() => void handleRevokeMember()}
      />

      <ConfirmDialog
        open={Boolean(archiveCircleTarget)}
        title="Archive this Care Circle?"
        message={`Archive "${archiveCircleTarget?.name ?? "this circle"}"? It will be hidden from your active list while preserving audit history.`}
        confirmLabel="Archive Circle"
        onCancel={() => setArchiveCircleTarget(null)}
        onConfirm={() => void handleArchiveCircle()}
      />

      <ConfirmDialog
        open={Boolean(leaveTarget)}
        title="Leave Care Circle?"
        message={`Leave ${leaveTarget?.owner_name ?? "this"}'s Care Circle? You will no longer see their shared health data until re-invited.`}
        confirmLabel="Leave Circle"
        onCancel={() => setLeaveTarget(null)}
        onConfirm={() => void handleLeaveCircle()}
      />

      <ConfirmDialog
        open={Boolean(revokeShareTarget)}
        title="Revoke emergency card?"
        message={`Revoke "${revokeShareTarget?.label ?? "this emergency card"}"? Anyone scanning this QR code will immediately lose access.`}
        confirmLabel="Revoke Card"
        onCancel={() => setRevokeShareTarget(null)}
        onConfirm={() => void handleRevokeShare()}
      />
    </div>
  );
}

export default function FamilyPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-6 py-12">
          <LoadingState title="Loading Family & Care Sharing..." />
        </div>
      }
    >
      <FamilyCareContent />
    </Suspense>
  );
}
