"use client";

import Link from "next/link";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  Check,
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
  Plus,
  Printer,
  QrCode,
  RefreshCw,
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
type SimplePreset = "full_family" | "caregiver" | "emergency_only";
type AuditCategory = "all" | "views" | "ai" | "permissions" | "invites";
type ActiveView = "home" | "summary" | "emergency" | "history";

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
  invited_by_name: string;
  role: RoleKey;
  allowed_permissions: PermissionKey[];
};

type DoctorSummary = {
  id: number;
  title: string;
  generated_at: string;
  questions_for_doctor: string[];
  summary_payload: {
    patient_identity?: { blood_group?: string };
    allergies?: Array<{ name: string; severity?: string }>;
    active_medicines?: Array<{ brand_name: string; strength?: string }>;
    mismatch_flags?: string[];
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
      daily_progress_note: string;
    };
  };
};

type EmergencyShare = {
  id: number;
  label: string;
  token: string;
  qr_payload: { public_path?: string };
  is_active: boolean;
  is_expired: boolean;
  expires_at: string;
  last_accessed_at: string | null;
};

const SIMPLE_PRESETS: Array<{ key: SimplePreset; label: string; desc: string }> = [
  { key: "full_family", label: "Full health", desc: "Reports, medicines, daily & AI (Recommended)" },
  { key: "caregiver", label: "Basic care", desc: "Allergies, medicines & symptoms" },
  { key: "emergency_only", label: "Emergency only", desc: "Blood group, allergies & contacts" }
];

const PERMISSION_META: Array<{ key: PermissionKey; label: string }> = [
  { key: "profile", label: "Profile & allergies" },
  { key: "reports", label: "Lab reports" },
  { key: "trends", label: "Health trends" },
  { key: "medications", label: "Medicines" },
  { key: "symptoms", label: "Symptoms" },
  { key: "journal", label: "Daily journal" },
  { key: "doctor_summary", label: "Doctor summary" },
  { key: "emergency_profile", label: "Emergency card" }
];

const PRESET_PERMS: Record<SimplePreset, PermissionKey[]> = {
  full_family: PERMISSION_META.map((p) => p.key),
  caregiver: ["profile", "medications", "symptoms", "emergency_profile"],
  emergency_only: ["emergency_profile"]
};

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

  // Navigation
  const [openMembershipId, setOpenMembershipId] = useState<number | null>(null);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  // Centered Privacy Modal (no tall right-side drawer!)
  const [privacyConnKey, setPrivacyConnKey] = useState<string | null>(null);
  const [privacyDuration, setPrivacyDuration] = useState<string>("ongoing");
  const [showFineTune, setShowFineTune] = useState(false);
  const [busyPerm, setBusyPerm] = useState(false);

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
  const [creatingShare, setCreatingShare] = useState(false);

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

  function durationToDays(): number | null {
    if (privacyDuration === "1") return 1;
    if (privacyDuration === "7") return 7;
    if (privacyDuration === "30") return 30;
    return null;
  }

  async function handlePreset(my: OutgoingGrant, preset: PresetKey) {
    if (!token) return;
    setBusyPerm(true);
    try {
      await apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/apply-preset/`, {
        method: "POST",
        token,
        body: { preset, expires_in_days: preset === "pause_all" ? null : durationToDays() }
      });
      await loadAll(token);
      flash(preset === "pause_all" ? `Paused sharing with ${my.display_name}.` : "Privacy updated.");
    } catch (err) {
      setError(extractApiError(err, "Could not update privacy."));
    } finally {
      setBusyPerm(false);
    }
  }

  async function handleToggle(my: OutgoingGrant, permission: PermissionKey, next: boolean) {
    if (!token) return;
    setBusyPerm(true);
    try {
      await apiJson(`/family-care/circles/${my.circle_id}/members/${my.id}/permissions/`, {
        method: "POST",
        token,
        body: { permission, is_allowed: next, expires_in_days: next ? durationToDays() : null }
      });
      await loadAll(token);
    } catch (err) {
      setError(extractApiError(err, "Could not update toggle."));
    } finally {
      setBusyPerm(false);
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
        body: { expires_in_hours: shareHours, label: shareLabel.trim() || "Emergency card" }
      });
      setEmergencyShares((prev) => [created, ...prev]);
      flash("Emergency QR ready.");
    } catch (err) {
      setError(extractApiError(err, "Could not create QR card."));
    } finally {
      setCreatingShare(false);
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
          {error ? <InlineValidation>{error}</InlineValidation> : null}
          {notice ? <SuccessLine>{notice}</SuccessLine> : null}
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

  // Quiet sub-view: My Doctor Summary
  if (view === "summary") {
    const speakText = activeSummary
      ? [
          activeSummary.summary_payload.narrative?.executive_brief ?? "",
          ...(activeSummary.summary_payload.narrative?.priority_findings ?? []),
          ...activeSummary.questions_for_doctor
        ]
          .filter(Boolean)
          .join(". ")
      : "";

    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 print:max-w-none print:p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <button
            type="button"
            onClick={() => setView("home")}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Family Care
          </button>
          <div className="flex flex-wrap gap-2">
            {activeSummary ? (
              <>
                <ReadAloudButton text={speakText} />
                <CopyQuestionsButton questions={activeSummary.questions_for_doctor} label="Copy Questions" />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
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
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {generatingSummary ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {generatingSummary ? "Generating..." : activeSummary ? "Refresh" : "Generate"}
            </button>
          </div>
        </div>

        {notice ? <SuccessLine>{notice}</SuccessLine> : null}

        {activeSummary ? (
          <article className="space-y-4 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">{activeSummary.title}</h1>
              <p className="text-xs text-slate-500">Generated {formatDateTime(activeSummary.generated_at)}</p>
            </div>
            {activeSummary.summary_payload.narrative?.executive_brief ? (
              <p className="rounded-2xl bg-blue-50/60 p-4 text-sm leading-6 text-slate-800">
                {activeSummary.summary_payload.narrative.executive_brief}
              </p>
            ) : null}
            {activeSummary.summary_payload.allergies?.length ? (
              <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
                <strong className="uppercase">Allergies:</strong>{" "}
                {activeSummary.summary_payload.allergies.map((a) => `${a.name}${a.severity ? ` (${a.severity})` : ""}`).join(", ")}
              </p>
            ) : null}
            {activeSummary.summary_payload.narrative?.priority_findings?.length ? (
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {activeSummary.summary_payload.narrative.priority_findings.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            ) : null}
            <div className="rounded-2xl bg-emerald-50/50 p-4">
              <p className="text-xs font-semibold uppercase text-emerald-900">Questions for your doctor</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-800">
                {activeSummary.questions_for_doctor.map((q, i) => <li key={i}>{q}</li>)}
              </ol>
            </div>
          </article>
        ) : (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center">
            <Stethoscope className="mx-auto h-9 w-9 text-claro-blue" aria-hidden />
            <p className="mt-3 text-sm font-semibold text-slate-900">No summary yet</p>
            <p className="mt-1 text-xs text-slate-500">Create a printable one-page brief for your next visit.</p>
          </div>
        )}
      </div>
    );
  }

  // Quiet sub-view: My Emergency QR
  if (view === "emergency") {
    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 print:max-w-none print:p-0">
        <div className="flex items-center justify-between print:hidden">
          <button
            type="button"
            onClick={() => setView("home")}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Family Care
          </button>
          <Link href="/profile" className="text-xs font-semibold text-slate-500 hover:text-claro-blue">
            Edit info in Profile →
          </Link>
        </div>

        {notice ? <SuccessLine>{notice}</SuccessLine> : null}

        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm print:hidden">
          <h1 className="text-lg font-semibold text-slate-900">My Emergency QR Card</h1>
          <p className="mt-1 text-xs text-slate-500">
            Anyone scanning this sees only critical info (blood group, allergies, active medicines, contacts) — no sign-in needed.
          </p>
          {emergencyPreview ? (
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-rose-50 px-3 py-1 font-semibold text-rose-800">
                Blood: {emergencyPreview.blood_group || "Not set"}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                Allergies: {emergencyPreview.allergies?.length ?? 0}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                Active meds: {emergencyPreview.current_medicines?.length ?? 0}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                Contacts: {emergencyPreview.emergency_contacts?.length ?? 0}
              </span>
            </div>
          ) : null}
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
            <input
              value={shareLabel}
              onChange={(e) => setShareLabel(e.target.value)}
              placeholder="Card name"
              className="min-h-10 flex-1 rounded-xl border border-slate-200 px-3 text-sm focus:border-claro-blue focus:outline-none focus-visible:outline-none"
            />
            <div className="flex gap-1.5">
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  onClick={() => setShareHours(opt.hours)}
                  className={cn(
                    "min-h-10 rounded-xl border px-3 text-xs font-semibold",
                    shareHours === opt.hours ? "border-rose-600 bg-rose-600 text-white" : "border-slate-200 text-slate-700"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={creatingShare}
              onClick={() => void handleCreateQr()}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-700"
            >
              {creatingShare ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
              Create QR
            </button>
          </div>
        </section>

        {activeShares.map((s) => {
          const publicPath = s.qr_payload?.public_path || `/emergency/${s.token}`;
          const fullUrl = `${origin}${publicPath}`;
          return (
            <article key={s.token} className="flex flex-col items-center gap-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:flex-row">
              <EmergencyQrCode url={fullUrl} size={156} showDownload />
              <div className="flex-1 space-y-2.5 text-center sm:text-left">
                <h2 className="text-lg font-semibold text-slate-900">{s.label}</h2>
                <p className="text-xs text-slate-500">
                  Expires {formatDateTime(s.expires_at)}
                  {s.last_accessed_at ? ` · Last scanned ${formatDateTime(s.last_accessed_at)}` : ""}
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1 sm:justify-start print:hidden">
                  <button
                    type="button"
                    onClick={() => void copyLink(fullUrl, "Emergency link")}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                  <a
                    href={publicPath}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-claro-blue"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevokeShareTarget(s)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-700"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        <ConfirmDialog
          open={Boolean(revokeShareTarget)}
          title="Revoke emergency card?"
          message={`Stop anyone with "${revokeShareTarget?.label ?? "this card"}" from viewing it?`}
          confirmLabel="Revoke"
          onCancel={() => setRevokeShareTarget(null)}
          onConfirm={() => void handleRevokeQr()}
        />
      </div>
    );
  }

  // Quiet sub-view: Access History & Settings (no right-side drawer!)
  if (view === "history") {
    const removedList = connections.filter(
      (c) => !c.their_grant_to_me && c.my_grant_to_them?.status === "revoked"
    );
    const filterItems: Array<{ key: AuditCategory; label: string }> = [
      { key: "all", label: "All" },
      { key: "views", label: "Views" },
      { key: "ai", label: "AI" },
      { key: "permissions", label: "Privacy" },
      { key: "invites", label: "Invites" }
    ];

    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setView("home")}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Family Care
          </button>
          {primaryCircle ? (
            <button
              type="button"
              onClick={() => setArchiveTarget(primaryCircle)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden />
              Archive circle
            </button>
          ) : null}
        </div>

        {notice ? <SuccessLine>{notice}</SuccessLine> : null}

        <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Access History</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Every time someone views your records, asks AI, or changes access.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {filterItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setAuditCategory(item.key)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-semibold transition",
                    auditCategory === item.key
                      ? "bg-claro-blue text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            {auditEvents.length ? (
              <ul className="divide-y divide-slate-100">
                {auditEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="flex flex-col gap-0.5 py-3 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="text-slate-800">{ev.summary || ev.action}</span>
                    <span className="text-xs text-slate-400">{formatDateTime(ev.created_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                No {auditCategory === "all" ? "" : `${filterItems.find((f) => f.key === auditCategory)?.label.toLowerCase()} `}activity recorded yet.
              </p>
            )}
          </div>
        </section>

        {removedList.length > 0 ? (
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">Removed members</h2>
            <ul className="mt-3 divide-y divide-slate-100">
              {removedList.map((c) => (
                <li key={c.connection_key} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-slate-700">{c.other_name}</span>
                  {c.my_grant_to_them ? (
                    <button
                      type="button"
                      onClick={() => void handleResend(c.my_grant_to_them!)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-claro-blue hover:bg-blue-50"
                    >
                      Re-invite
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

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

  // MAIN SINGLE CALM SCREEN
  const visibleConnections = connections.filter(
    (c) => c.their_grant_to_me || c.my_grant_to_them?.status !== "revoked"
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

      {error ? <InlineValidation>{error}</InlineValidation> : null}
      {notice ? <SuccessLine>{notice}</SuccessLine> : null}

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
                className="relative flex items-center justify-between gap-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-slate-300"
              >
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => theirs && setOpenMembershipId(theirs.membership_id)}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-3.5 text-left",
                    clickable ? "cursor-pointer" : "cursor-default"
                  )}
                >
                  <div
                    className={cn(
                      "grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-sm font-bold",
                      conn.direction === "mutual"
                        ? "bg-emerald-100 text-emerald-800"
                        : theirs
                          ? "bg-blue-50 text-claro-blue"
                          : "bg-slate-100 text-slate-600"
                    )}
                  >
                    {initials(conn.other_name)}
                  </div>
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
                    </div>
                    <p
                      className={cn(
                        "mt-0.5 truncate text-xs",
                        conn.urgent_alert_count > 0 ? "font-semibold text-rose-700" : "text-slate-500"
                      )}
                    >
                      {simpleStatusLine(conn)}
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1.5">
                  {clickable ? (
                    <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setOpenMenuKey(menuIsOpen ? null : conn.connection_key)}
                    className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
                    aria-label={`Options for ${conn.other_name}`}
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                {/* Quiet ⋯ Action Menu */}
                {menuIsOpen ? (
                  <div className="absolute right-4 top-16 z-20 w-52 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
                    {conn.direction === "incoming" && theirs ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuKey(null);
                          setShareBackPreset("full_family");
                          setShareBackTarget({ membershipId: theirs.membership_id, name: conn.other_name });
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                        Share my health back
                      </button>
                    ) : null}
                    {my && my.status !== "revoked" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuKey(null);
                          setShowFineTune(false);
                          setPrivacyDuration("ongoing");
                          setPrivacyConnKey(conn.connection_key);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden />
                        Privacy & sharing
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

      {/* QUIET UTILITY STRIP (Replaces 2 Extra Top Tabs!) */}
      <section className="grid gap-3 pt-2 sm:grid-cols-2">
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

      {/* CENTERED PRIVACY MODAL (No tall right-side drawer!) */}
      <Modal
        title={`Privacy for ${privacyConnection?.other_name ?? ""}`}
        open={Boolean(privacyConnection?.my_grant_to_them)}
        onClose={() => setPrivacyConnKey(null)}
      >
        {privacyConnection?.my_grant_to_them ? (() => {
          const my = privacyConnection.my_grant_to_them;
          const grantMap = new Map(my.permission_grants.map((g) => [g.permission, g]));
          return (
            <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Access level
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: "full_family" as PresetKey, label: "Full health" },
                    { key: "caregiver" as PresetKey, label: "Basic care" },
                    { key: "emergency_only" as PresetKey, label: "Emergency" },
                    { key: "pause_all" as PresetKey, label: "Paused" }
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={busyPerm}
                      onClick={() => void handlePreset(my, opt.key)}
                      className={cn(
                        "min-h-10 rounded-xl border text-xs font-semibold transition",
                        opt.key === "pause_all"
                          ? "border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                          : "border-slate-200 bg-white text-slate-800 hover:border-claro-blue hover:bg-blue-50"
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Duration
                <select
                  value={privacyDuration}
                  onChange={(e) => setPrivacyDuration(e.target.value)}
                  className="mt-2 min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800"
                >
                  <option value="ongoing">Ongoing (until I change it)</option>
                  <option value="1">24 hours</option>
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                </select>
              </label>

              {my.last_viewed_at ? (
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  Last viewed: {formatDateTime(my.last_viewed_at)}
                </p>
              ) : null}

              <div className="border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setShowFineTune((v) => !v)}
                  className="text-xs font-semibold text-claro-blue hover:underline"
                >
                  {showFineTune ? "Hide individual areas ⌄" : "Fine-tune individual areas ›"}
                </button>
                {showFineTune ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {PERMISSION_META.map((perm) => {
                      const g = grantMap.get(perm.key);
                      const expired = g?.expires_at && new Date(g.expires_at) <= new Date();
                      const on = Boolean(g?.is_allowed && !expired);
                      return (
                        <button
                          key={perm.key}
                          type="button"
                          disabled={busyPerm}
                          onClick={() => void handleToggle(my, perm.key, !on)}
                          className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left"
                        >
                          <span className="text-xs font-semibold text-slate-800">{perm.label}</span>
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

              <button
                type="button"
                onClick={() => setRemoveTarget(my)}
                className="flex w-full min-h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Remove {privacyConnection.other_name}
              </button>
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
