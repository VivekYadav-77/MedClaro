"use client";

import Link from "next/link";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Droplets,
  ExternalLink,
  Eye,
  FileHeart,
  History,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Phone,
  Pill,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  TrendingUp,
  UserCheck,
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
import { EmptyState, LoadingState, UnauthorizedState } from "@/components/app-states";
import {
  CopyQuestionsButton,
  ReadAloudButton,
  formatLocalDate
} from "@/components/analysis-helpers";
import { EmergencyQrCode } from "@/components/emergency-qr";
import { apiGet, apiJson } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/ui";

type PermissionKey =
  | "profile"
  | "reports"
  | "trends"
  | "medications"
  | "symptoms"
  | "journal"
  | "doctor_summary"
  | "emergency_profile";

type RoleKey =
  | "owner"
  | "parent"
  | "child"
  | "doctor"
  | "caregiver"
  | "emergency_contact";

type PresetKey = "emergency_only" | "caregiver" | "doctor_visit" | "full_family" | "pause_all";
type AuditCategory = "all" | "views" | "permissions" | "invites";
type TabKey = "circle" | "shared" | "summary" | "emergency";

type PermissionGrant = {
  id: number;
  permission: PermissionKey;
  is_allowed: boolean;
  expires_at: string | null;
  created_at: string;
};

type Membership = {
  id: number;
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
};

type FamilyCircle = {
  id: number;
  name: string;
  description: string;
  is_active: boolean;
  created_at: string;
  memberships: Membership[];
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
  expires_at: string;
  membership: Membership;
};

type InvitePreview = {
  token: string;
  status: string;
  is_expired: boolean;
  expires_at: string;
  circle_name: string;
  circle_description: string;
  invited_by_name: string;
  member_display_name: string;
  role: RoleKey;
  email: string;
  allowed_permissions: PermissionKey[];
};

type SharedPersonCard = {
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

type EmergencyProfile = {
  patient_name?: string;
  age?: number | null;
  gender?: string;
  blood_group?: string;
  allergies?: Array<{ name: string; reaction?: string; severity?: string }>;
  current_medicines?: Array<{ brand_name: string; active_ingredient?: string; strength?: string }>;
  known_diseases?: Array<{ name: string; status?: string }>;
  emergency_contacts?: Array<{
    name: string;
    relation?: string;
    phone?: string;
    email?: string;
    is_primary?: boolean;
  }>;
};

type SharedOverview = {
  membership_id: number;
  circle_name: string;
  owner_name: string;
  role: RoleKey;
  allowed_permissions: PermissionKey[];
  viewed_at: string;
  care_brief?: {
    status: "attention" | "steady" | "limited";
    headline: string;
    summary: string;
    highlights: string[];
  };
  profile: {
    identity: {
      username: string;
      email: string;
      age: number | null;
      gender: string;
      blood_group: string;
      location: string;
    };
    known_conditions: Array<{ name: string; status?: string; diagnosed_year?: number | null }>;
    allergies: Array<{ name: string; reaction?: string; severity?: string }>;
    emergency_contacts: Array<{
      name: string;
      relation?: string;
      phone?: string;
      email?: string;
      is_primary?: boolean;
    }>;
  } | null;
  reports: {
    active: Array<{
      id: number;
      document_title: string;
      source_date: string | null;
      health_score: number | null;
      health_status: string;
      overall_summary: string;
      key_findings: string[];
      user_status: string;
    }>;
    archived: Array<{
      id: number;
      document_title: string;
      source_date: string | null;
      health_score: number | null;
      health_status: string;
      user_status: string;
    }>;
  } | null;
  trends: Array<{
    biomarker: string;
    label: string;
    latest_value: string | number;
    unit: string;
    risk_awareness: string[];
  }> | null;
  medications: {
    active: Array<{
      id: number;
      brand_name: string;
      active_ingredient: string;
      strength: string;
      purpose: string;
      dosage: string;
      frequency: string;
      timing: string;
      is_expired: boolean;
      user_status: string;
    }>;
    past: Array<{
      id: number;
      brand_name: string;
      strength: string;
      user_status: string;
      user_reason: string;
      is_expired: boolean;
    }>;
    mismatch_flags: string[];
    warnings: Array<{
      title: string;
      severity: string;
      medicine: string | null;
      message: string;
      is_expired_rx: boolean;
    }>;
  } | null;
  symptoms: Array<{
    id: number;
    symptom: string;
    severity: string;
    pain_level: number | null;
    started_at: string;
    ended_at: string | null;
    doctor_consultation_recommended: boolean;
    notes: string;
  }> | null;
  journal: Array<{
    entry_date: string;
    title: string;
    mood: number | null;
    stress: number | null;
    sleep_hours: string | null;
    water_ml: number | null;
    systolic_bp: number | null;
    diastolic_bp: number | null;
    blood_sugar_mg_dl: number | null;
    notes: string;
  }> | null;
  weekly_progress: {
    improved: Array<{ metric: string; previous: number | null; current: number; delta: number | null; unit: string }>;
    needs_attention: Array<{ metric: string; previous: number | null; current: number; delta: number | null; unit: string }>;
    mismatch_messages: string[];
  } | null;
  doctor_summary: {
    id: number;
    title: string;
    generated_at: string;
    narrative?: {
      executive_brief: string;
      priority_findings: string[];
      active_medication_review: string;
      daily_progress_note: string;
    };
    questions_for_doctor: string[];
  } | null;
  emergency_profile: EmergencyProfile | null;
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
    known_conditions?: Array<{ name: string; status?: string }>;
    allergies?: Array<{ name: string; reaction?: string; severity?: string }>;
    active_medicines?: Array<{
      brand_name: string;
      active_ingredient?: string;
      strength?: string;
      purpose?: string;
      dosage?: string;
      frequency?: string;
      is_expired?: boolean;
      user_status?: string;
    }>;
    past_medicines?: Array<{
      brand_name: string;
      strength?: string;
      user_status?: string;
      user_reason?: string;
      is_expired?: boolean;
    }>;
    active_reports?: Array<{
      document_title: string;
      source_date?: string | null;
      health_score?: number | null;
      health_status?: string;
      key_findings?: string[];
    }>;
    medication_warnings?: Array<{
      title: string;
      severity: string;
      medicine?: string | null;
      message: string;
      is_expired_rx?: boolean;
    }>;
    weekly_progress?: {
      improved?: Array<{ metric: string; current: number; unit: string }>;
      needs_attention?: Array<{ metric: string; current: number; unit: string }>;
      mismatch_messages?: string[];
    };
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
  qr_payload: {
    public_path?: string;
    access_path?: string;
    expires_at?: string;
  };
  profile_payload: EmergencyProfile;
  is_active: boolean;
  is_expired: boolean;
  expires_at: string;
  last_accessed_at: string | null;
  created_at: string;
};

const PERMISSION_META: Array<{ key: PermissionKey; label: string; description: string }> = [
  { key: "profile", label: "Profile & allergies", description: "Blood group, conditions, allergies, contacts" },
  { key: "reports", label: "Lab reports", description: "Scores, summaries, and report status" },
  { key: "trends", label: "Health trends", description: "Long-term biomarker direction" },
  { key: "medications", label: "Medicines", description: "Active vs past prescriptions & alerts" },
  { key: "symptoms", label: "Symptoms", description: "Ongoing and past symptom logs" },
  { key: "journal", label: "Daily journal", description: "Sleep, mood, BP, sugar, and notes" },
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
  if (s === "active" || s === "good" || s === "stable" || s === "improving") {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200/80";
  }
  if (s === "invited" || s === "pending" || s === "needs_attention" || s === "moderate") {
    return "bg-amber-50 text-amber-800 ring-amber-200/80";
  }
  if (s === "revoked" || s === "critical" || s === "high" || s === "worsening" || s === "severe") {
    return "bg-rose-50 text-rose-700 ring-rose-200/80";
  }
  return "bg-slate-100 text-slate-600 ring-slate-200/80";
}

function humanizeFlag(flag: string) {
  if (flag.startsWith("taking_expired_rx:")) {
    return `Marked active on expired prescription: ${flag.split(":")[1]}`;
  }
  if (flag.startsWith("stopped_for_side_effect:")) {
    return `Previously stopped for side effects: ${flag.split(":")[1]}`;
  }
  if (flag === "feels_worse_despite_stable_metrics") {
    return "Feels worse despite steady logged numbers";
  }
  if (flag === "feels_better_despite_worsening_metrics") {
    return "Feels better while some logged metrics slipped";
  }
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
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditCategory, setAuditCategory] = useState<AuditCategory>("all");
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [urlInvitePreview, setUrlInvitePreview] = useState<InvitePreview | null>(null);
  const [sharedList, setSharedList] = useState<SharedPersonCard[]>([]);
  const [selectedSharedId, setSelectedSharedId] = useState<number | null>(null);
  const [sharedOverview, setSharedOverview] = useState<SharedOverview | null>(null);
  const [sharedLoading, setSharedLoading] = useState(false);

  const [summaries, setSummaries] = useState<DoctorSummary[]>([]);
  const [selectedSummaryId, setSelectedSummaryId] = useState<number | null>(null);
  const [generatingSummary, setGeneratingSummary] = useState(false);

  const [emergencyPreview, setEmergencyPreview] = useState<EmergencyProfile | null>(null);
  const [emergencyShares, setEmergencyShares] = useState<EmergencyShare[]>([]);
  const [shareLabel, setShareLabel] = useState("Emergency profile");
  const [shareHours, setShareHours] = useState(72);
  const [creatingShare, setCreatingShare] = useState(false);

  // UI state
  const [expandedMemberId, setExpandedMemberId] = useState<number | null>(null);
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
  const [invitePerms, setInvitePerms] = useState<PermissionKey[]>(ROLE_DEFAULT_PREVIEW.caregiver);
  const [sendingInvite, setSendingInvite] = useState(false);

  const [revokeMemberTarget, setRevokeMemberTarget] = useState<Membership | null>(null);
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

  const loadAll = useCallback(async (authToken: string) => {
    setError("");
    const [circlesRes, pendingRes, sharedRes, summariesRes, sharesRes, previewRes] =
      await Promise.allSettled([
        apiGet<FamilyCircle[]>("/family-care/circles/", authToken),
        apiGet<PendingInvite[]>("/family-care/invitations/pending/", authToken),
        apiGet<SharedPersonCard[]>("/family-care/shared-with-me/", authToken),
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

    if (pendingRes.status === "fulfilled") setPendingInvites(pendingRes.value);
    else failed.push("pending invitations");

    if (sharedRes.status === "fulfilled") setSharedList(sharedRes.value);
    else failed.push("shared profiles");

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
        if (preview.status === "pending" && !preview.is_expired) {
          setUrlInvitePreview(preview);
        } else {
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

  async function openSharedPerson(membershipId: number) {
    if (!token) return;
    setSelectedSharedId(membershipId);
    setSharedLoading(true);
    setError("");
    try {
      const overview = await apiGet<SharedOverview>(
        `/family-care/shared-with-me/${membershipId}/overview/`,
        token
      );
      setSharedOverview(overview);
    } catch (err) {
      setError(extractApiError(err, "Could not load this loved one's shared health overview."));
      setSharedOverview(null);
    } finally {
      setSharedLoading(false);
    }
  }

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

  function openNewCircleModal() {
    setEditingCircle(null);
    setCircleName("");
    setCircleDesc("");
    setCircleModalOpen(true);
  }

  function openEditCircleModal(circle: FamilyCircle) {
    setEditingCircle(circle);
    setCircleName(circle.name);
    setCircleDesc(circle.description || "");
    setCircleModalOpen(true);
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
      setCircleName("");
      setCircleDesc("");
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

  function handleRoleChange(nextRole: Exclude<RoleKey, "owner">) {
    setInviteRole(nextRole);
    setInvitePerms(ROLE_DEFAULT_PREVIEW[nextRole]);
  }

  function toggleInvitePerm(perm: PermissionKey) {
    setInvitePerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  }

  async function handleInviteMember(event: FormEvent) {
    event.preventDefault();
    if (!token || !activeCircle || !inviteName.trim()) return;
    setSendingInvite(true);
    setError("");
    try {
      const invitation = await apiJson<{ token: string; invite_path: string }>(
        `/family-care/circles/${activeCircle.id}/invite/`,
        {
          method: "POST",
          token,
          body: {
            display_name: inviteName.trim(),
            email: inviteEmail.trim(),
            role: inviteRole,
            expires_in_days: 14,
            permissions: invitePerms
          }
        }
      );
      setInviteModalOpen(false);
      setInviteName("");
      setInviteEmail("");
      setInviteRole("caregiver");
      setInvitePerms(ROLE_DEFAULT_PREVIEW.caregiver);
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

  async function handleResendInvite(circleId: number, membership: Membership) {
    if (!token) return;
    setResendingFor(membership.id);
    setError("");
    try {
      const invitation = await apiJson<{ invite_path: string }>(
        `/family-care/circles/${circleId}/members/${membership.id}/resend/`,
        { method: "POST", token }
      );
      await loadAll(token);
      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${invitation.invite_path}`
          : invitation.invite_path;
      await navigator.clipboard?.writeText(fullUrl).catch(() => undefined);
      flashNotice(`Fresh invite link copied for ${membership.display_name}.`);
    } catch (err) {
      setError(extractApiError(err, "Could not refresh invitation link."));
    } finally {
      setResendingFor(null);
    }
  }

  async function handleAcceptInvite(inviteToken: string) {
    if (!token) return;
    setInviteActionLoading(inviteToken);
    setError("");
    try {
      await apiJson(`/family-care/invitations/${encodeURIComponent(inviteToken)}/accept/`, {
        method: "POST",
        token
      });
      setUrlInvitePreview(null);
      if (inviteQueryToken) router.replace("/family");
      await loadAll(token);
      setTab("shared");
      flashNotice("Invitation accepted! You can now view what was shared with you.");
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

  async function handleTogglePermission(
    circleId: number,
    membership: Membership,
    permission: PermissionKey,
    nextAllowed: boolean
  ) {
    if (!token) return;
    const key = `${membership.id}:${permission}`;
    setTogglingKey(key);
    setError("");

    setCircles((prev) =>
      prev.map((circle) =>
        circle.id !== circleId
          ? circle
          : {
              ...circle,
              memberships: circle.memberships.map((m) => {
                if (m.id !== membership.id) return m;
                const existing = m.permission_grants.find((g) => g.permission === permission);
                const nextGrants = existing
                  ? m.permission_grants.map((g) =>
                      g.permission === permission ? { ...g, is_allowed: nextAllowed } : g
                    )
                  : [
                      ...m.permission_grants,
                      {
                        id: Date.now(),
                        permission,
                        is_allowed: nextAllowed,
                        expires_at: null,
                        created_at: new Date().toISOString()
                      }
                    ];
                return { ...m, permission_grants: nextGrants };
              })
            }
      )
    );

    try {
      await apiJson(
        `/family-care/circles/${circleId}/members/${membership.id}/permissions/`,
        {
          method: "POST",
          token,
          body: {
            permission,
            is_allowed: nextAllowed,
            expires_in_days: nextAllowed ? presetExpiryDays : null
          }
        }
      );
      await Promise.all([loadAll(token), loadAudit(token, circleId, auditCategory)]);
      flashNotice(
        `${nextAllowed ? "Enabled" : "Hidden"} ${permission.replaceAll("_", " ")} for ${membership.display_name}.`
      );
    } catch (err) {
      setError(extractApiError(err, "Could not update permission."));
      await loadAll(token);
    } finally {
      setTogglingKey("");
    }
  }

  async function handleApplyPreset(circleId: number, membership: Membership, preset: PresetKey) {
    if (!token) return;
    setApplyingPresetFor(membership.id);
    setError("");
    try {
      await apiJson(
        `/family-care/circles/${circleId}/members/${membership.id}/apply-preset/`,
        {
          method: "POST",
          token,
          body: {
            preset,
            expires_in_days: preset === "pause_all" ? null : presetExpiryDays
          }
        }
      );
      await Promise.all([loadAll(token), loadAudit(token, circleId, auditCategory)]);
      flashNotice(
        preset === "pause_all"
          ? `Paused all sharing for ${membership.display_name}.`
          : `Applied "${preset.replaceAll("_", " ")}" preset to ${membership.display_name}.`
      );
    } catch (err) {
      setError(extractApiError(err, "Could not apply permission preset."));
    } finally {
      setApplyingPresetFor(null);
    }
  }

  async function handleRevokeMember() {
    if (!token || !activeCircle || !revokeMemberTarget) return;
    setError("");
    try {
      await apiJson(
        `/family-care/circles/${activeCircle.id}/members/${revokeMemberTarget.id}/revoke/`,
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
      setSelectedSharedId(null);
      setSharedOverview(null);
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
        body: {
          expires_in_hours: shareHours,
          label: shareLabel.trim() || "Emergency profile"
        }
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
      setEmergencyShares((prev) =>
        prev.map((s) => (s.token === updated.token ? updated : s))
      );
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

  const sharedSpeakText = sharedOverview?.care_brief
    ? [
        sharedOverview.care_brief.headline,
        sharedOverview.care_brief.summary,
        ...sharedOverview.care_brief.highlights
      ]
        .filter(Boolean)
        .join(". ")
    : "";

  const activeViewersCount = activeCircle
    ? activeCircle.memberships.filter((m) => m.status === "active" && m.role !== "owner").length
    : 0;
  const pendingMemberCount = activeCircle
    ? activeCircle.memberships.filter((m) => m.status === "invited").length
    : 0;
  const mostRecentView = activeCircle
    ? activeCircle.memberships
        .map((m) => m.last_viewed_at)
        .filter((v): v is string => Boolean(v))
        .sort()
        .reverse()[0] ?? null
    : null;

  const tabs: Array<{ key: TabKey; label: string; count?: number }> = [
    {
      key: "circle",
      label: "Care Circle",
      count: circles.reduce(
        (n, c) => n + c.memberships.filter((m) => m.status !== "revoked").length,
        0
      )
    },
    { key: "shared", label: "Shared With Me", count: sharedList.length },
    { key: "summary", label: "Doctor Summary", count: summaries.length },
    { key: "emergency", label: "Emergency Card", count: activeShares.length }
  ];

  const origin = typeof window !== "undefined" ? window.location.origin : "";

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
            Keep trusted family members or doctors in the loop with time-limited privacy controls, AI pre-visit briefs, and a scannable emergency card.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            type="button"
            onClick={openNewCircleModal}
          >
            <Plus className="h-4 w-4" aria-hidden />
            New Circle
          </button>
          {activeCircle ? (
            <button
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
              type="button"
              onClick={() => {
                setInviteRole("caregiver");
                setInvitePerms(ROLE_DEFAULT_PREVIEW.caregiver);
                setInviteModalOpen(true);
              }}
            >
              <UserPlus className="h-4 w-4" aria-hidden />
              Invite Loved One
            </button>
          ) : null}
        </div>
      </header>

      {/* Alerts */}
      <div className="print:hidden">
        {error ? <InlineValidation>{error}</InlineValidation> : null}
        {notice ? <SuccessLine>{notice}</SuccessLine> : null}
      </div>

      {/* Incoming Invite Banner */}
      {urlInvitePreview ? (
        <section className="rounded-3xl border border-blue-200 bg-blue-50/70 p-5 shadow-sm print:hidden">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-claro-blue text-white">
                <Mail className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {urlInvitePreview.invited_by_name} invited you to &ldquo;{urlInvitePreview.circle_name}&rdquo;
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Role: <strong>{ROLE_LABELS[urlInvitePreview.role]}</strong> · Access to:{" "}
                  {urlInvitePreview.allowed_permissions.map((p) => p.replaceAll("_", " ")).join(", ") || "Emergency info"}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                type="button"
                disabled={inviteActionLoading === urlInvitePreview.token}
                onClick={() => void handleDeclineInvite(urlInvitePreview.token)}
              >
                Decline
              </button>
              <button
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-4 text-sm font-semibold text-white hover:bg-blue-700"
                type="button"
                disabled={inviteActionLoading === urlInvitePreview.token}
                onClick={() => void handleAcceptInvite(urlInvitePreview.token)}
              >
                {inviteActionLoading === urlInvitePreview.token ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Check className="h-4 w-4" aria-hidden />
                )}
                Accept Invite
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {pendingInvites
        .filter((inv) => inv.token !== urlInvitePreview?.token)
        .map((inv) => (
          <section
            className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-sm print:hidden"
            key={inv.token}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                  <Mail className="h-5 w-5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Pending invite from {inv.invited_by_name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Circle: <strong>{inv.circle_name}</strong> · Role:{" "}
                    <strong>{ROLE_LABELS[inv.membership.role]}</strong> · Expires{" "}
                    {formatLocalDate(inv.expires_at)}
                  </p>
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
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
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
          </section>
        ))}

      {/* Underline tabs */}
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

      {/* TAB 1: CARE CIRCLE */}
      {tab === "circle" ? (
        <div className="space-y-6">
          {!circles.length ? (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-sm">
              <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-50 text-claro-blue">
                <Users className="h-7 w-7" aria-hidden />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-slate-900">
                Create your first Care Circle
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-slate-600">
                Invite a parent, partner, caregiver, or doctor and choose exactly which health areas they can view. You can pause or revoke access anytime.
              </p>
              <button
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                type="button"
                onClick={openNewCircleModal}
              >
                <Plus className="h-4 w-4" aria-hidden />
                Create Care Circle
              </button>
            </div>
          ) : (
            <>
              {circles.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  {circles.map((circle) => (
                    <button
                      key={circle.id}
                      type="button"
                      onClick={() => setSelectedCircleId(circle.id)}
                      className={cn(
                        "rounded-full border px-4 py-1.5 text-sm font-semibold transition",
                        activeCircle?.id === circle.id
                          ? "border-claro-blue bg-blue-50 text-claro-blue"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      {circle.name}
                    </button>
                  ))}
                </div>
              ) : null}

              {activeCircle ? (
                <div className="space-y-4">
                  {/* Circle Header + Privacy Snapshot */}
                  <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h2 className="text-lg font-semibold text-slate-900">{activeCircle.name}</h2>
                        <p className="mt-0.5 text-sm text-slate-500">
                          {activeCircle.description || "Private circle controlled solely by you."}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditCircleModal(activeCircle)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchiveCircleTarget(activeCircle)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Archive className="h-3.5 w-3.5" aria-hidden />
                          Archive
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-3">
                      <div className="flex items-center gap-2.5 rounded-2xl bg-slate-50 px-3.5 py-2.5">
                        <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />
                        <span className="text-xs text-slate-600">
                          <strong className="text-slate-900">{activeViewersCount}</strong> active viewer{activeViewersCount === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 rounded-2xl bg-slate-50 px-3.5 py-2.5">
                        <Mail className="h-4 w-4 text-amber-600" aria-hidden />
                        <span className="text-xs text-slate-600">
                          <strong className="text-slate-900">{pendingMemberCount}</strong> pending invite{pendingMemberCount === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 rounded-2xl bg-slate-50 px-3.5 py-2.5">
                        <Eye className="h-4 w-4 text-claro-blue" aria-hidden />
                        <span className="truncate text-xs text-slate-600">
                          Last viewed:{" "}
                          <strong className="text-slate-900">
                            {mostRecentView ? formatLocalDate(mostRecentView) : "Not yet"}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Member Cards */}
                  <div className="space-y-3">
                    {activeCircle.memberships.map((member) => {
                      const isOwner = member.role === "owner";
                      const isRevoked = member.status === "revoked";
                      const isExpanded = expandedMemberId === member.id;
                      const grantMap = new Map(
                        member.permission_grants.map((g) => [g.permission, g])
                      );
                      const allowedCount = PERMISSION_META.filter((p) => {
                        const g = grantMap.get(p.key);
                        if (!g || !g.is_allowed) return false;
                        return !g.expires_at || new Date(g.expires_at) > new Date();
                      }).length;
                      const fullInviteUrl = member.invite_path
                        ? `${origin}${member.invite_path}`
                        : "";

                      return (
                        <article
                          key={member.id}
                          className={cn(
                            "rounded-3xl border bg-white p-5 shadow-sm transition",
                            isRevoked ? "border-slate-200/60 opacity-65" : "border-slate-200/80"
                          )}
                        >
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-center gap-3.5">
                              <div
                                className={cn(
                                  "grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-sm font-bold",
                                  isOwner
                                    ? "bg-claro-blue text-white"
                                    : isRevoked
                                      ? "bg-slate-100 text-slate-400"
                                      : "bg-emerald-50 text-emerald-700"
                                )}
                              >
                                {initials(member.display_name)}
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-semibold text-slate-900">
                                    {member.display_name}
                                  </h3>
                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                    {ROLE_LABELS[member.role]}
                                  </span>
                                  <span
                                    className={cn(
                                      "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1",
                                      statusPillClasses(member.status)
                                    )}
                                  >
                                    {member.status}
                                  </span>
                                  {member.invitation_expired ? (
                                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
                                      Link expired
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {member.email || "No email provided"} ·{" "}
                                  {isOwner
                                    ? "Full control"
                                    : `${allowedCount} of ${PERMISSION_META.length} areas allowed`}
                                  {member.last_viewed_at
                                    ? ` · Last viewed ${formatDateTime(member.last_viewed_at)}`
                                    : ""}
                                </p>
                              </div>
                            </div>

                            {!isOwner && !isRevoked ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {member.status === "invited" && fullInviteUrl && !member.invitation_expired ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyText(`inv-${member.id}`, fullInviteUrl, "Invite link")
                                    }
                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                                  >
                                    {copiedId === `inv-${member.id}` ? (
                                      <Check className="h-3.5 w-3.5" aria-hidden />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" aria-hidden />
                                    )}
                                    Copy Link
                                  </button>
                                ) : null}
                                {member.status === "invited" ? (
                                  <button
                                    type="button"
                                    disabled={resendingFor === member.id}
                                    onClick={() => void handleResendInvite(activeCircle.id, member)}
                                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                                  >
                                    {resendingFor === member.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                    ) : (
                                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                                    )}
                                    Refresh Link
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setExpandedMemberId(isExpanded ? null : member.id)}
                                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Lock className="h-3.5 w-3.5" aria-hidden />
                                  Permissions
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" aria-hidden />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRevokeMemberTarget(member)}
                                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                  Remove
                                </button>
                              </div>
                            ) : !isOwner && isRevoked ? (
                              <button
                                type="button"
                                disabled={resendingFor === member.id}
                                onClick={() => void handleResendInvite(activeCircle.id, member)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                                Re-invite
                              </button>
                            ) : null}
                          </div>

                          {/* Expandable Live Permission Panel with Presets & Expiry */}
                          {isExpanded && !isOwner && !isRevoked ? (
                            <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                              <div className="flex flex-col gap-3 rounded-2xl bg-slate-50 p-3.5 lg:flex-row lg:items-center lg:justify-between">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Presets:
                                  </span>
                                  {PRESET_OPTIONS.map((preset) => (
                                    <button
                                      key={preset.key}
                                      type="button"
                                      disabled={applyingPresetFor === member.id}
                                      onClick={() =>
                                        void handleApplyPreset(activeCircle.id, member, preset.key)
                                      }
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
                                  const busy = togglingKey === `${member.id}:${perm.key}`;
                                  return (
                                    <button
                                      key={perm.key}
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleTogglePermission(
                                          activeCircle.id,
                                          member,
                                          perm.key,
                                          !enabled
                                        )
                                      }
                                      className={cn(
                                        "flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition",
                                        enabled
                                          ? "border-emerald-200 bg-emerald-50/40"
                                          : "border-slate-200/80 bg-slate-50/50 hover:bg-slate-50"
                                      )}
                                    >
                                      <div>
                                        <p className="text-xs font-semibold text-slate-900">
                                          {perm.label}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          {perm.description}
                                        </p>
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

                  {/* Filterable Collapsible Audit Log */}
                  <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm">
                    <button
                      type="button"
                      onClick={() => setAuditOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between px-5 py-4 text-left"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                        <History className="h-4 w-4 text-slate-500" aria-hidden />
                        Access & Activity Log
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
                      <div className="space-y-3 border-t border-slate-100 px-5 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          {(["all", "views", "permissions", "invites"] as AuditCategory[]).map(
                            (cat) => (
                              <button
                                key={cat}
                                type="button"
                                onClick={() => setAuditCategory(cat)}
                                className={cn(
                                  "rounded-full px-3 py-1 text-xs font-semibold capitalize transition",
                                  auditCategory === cat
                                    ? "bg-claro-blue text-white"
                                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                )}
                              >
                                {cat}
                              </button>
                            )
                          )}
                        </div>
                        {auditEvents.length ? (
                          <ul className="divide-y divide-slate-100">
                            {auditEvents.slice(0, 20).map((ev) => (
                              <li
                                key={ev.id}
                                className="flex flex-col gap-0.5 py-2.5 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                              >
                                <span className="text-slate-700">{ev.summary || ev.action}</span>
                                <span className="text-xs text-slate-400">
                                  {formatDateTime(ev.created_at)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-slate-500">No matching activity yet.</p>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* TAB 2: SHARED WITH ME */}
      {tab === "shared" ? (
        <div className="space-y-5">
          {selectedSharedId && (sharedLoading || sharedOverview) ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSharedId(null);
                    setSharedOverview(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-claro-blue hover:underline"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  All loved ones
                </button>
                {sharedOverview ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void openSharedPerson(sharedOverview.membership_id)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveTarget(sharedOverview)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden />
                      Leave Circle
                    </button>
                  </div>
                ) : null}
              </div>

              {sharedLoading ? (
                <LoadingState title="Loading shared health status..." />
              ) : sharedOverview ? (
                <div className="space-y-5">
                  <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3.5">
                      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-base font-bold text-emerald-700">
                        {initials(sharedOverview.owner_name)}
                      </div>
                      <div>
                        <h2 className="text-xl font-semibold text-slate-900">
                          {sharedOverview.owner_name}
                        </h2>
                        <p className="text-xs text-slate-500">
                          {sharedOverview.circle_name} · Your role:{" "}
                          {ROLE_LABELS[sharedOverview.role]}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {sharedOverview.allowed_permissions.map((perm) => (
                        <span
                          key={perm}
                          className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-emerald-700"
                        >
                          {perm.replaceAll("_", " ")}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Care Brief Hero Strip */}
                  {sharedOverview.care_brief ? (
                    <section
                      className={cn(
                        "rounded-3xl border p-5 shadow-sm",
                        sharedOverview.care_brief.status === "attention"
                          ? "border-amber-200 bg-amber-50/70"
                          : sharedOverview.care_brief.status === "limited"
                            ? "border-blue-200 bg-blue-50/60"
                            : "border-emerald-200 bg-emerald-50/60"
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                            Care Status Snapshot
                          </p>
                          <h3 className="mt-1 text-base font-semibold text-slate-900">
                            {sharedOverview.care_brief.headline}
                          </h3>
                          <p className="mt-0.5 text-sm text-slate-700">
                            {sharedOverview.care_brief.summary}
                          </p>
                        </div>
                        <ReadAloudButton text={sharedSpeakText} />
                      </div>
                      {sharedOverview.care_brief.highlights.length ? (
                        <ul className="mt-3 flex flex-wrap gap-2">
                          {sharedOverview.care_brief.highlights.map((item) => (
                            <li
                              key={item}
                              className="rounded-full bg-white/90 px-3 py-1 text-xs font-medium text-slate-800 ring-1 ring-slate-200/80"
                            >
                              {item}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Emergency Profile Card (rendered whenever emergency_profile permission is ON!) */}
                  {sharedOverview.emergency_profile && !sharedOverview.profile ? (
                    <section className="rounded-3xl border-2 border-rose-200 bg-white p-6 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-rose-700">
                          <ShieldAlert className="h-5 w-5" aria-hidden />
                          <h3 className="text-base font-bold uppercase tracking-wide">
                            Emergency Information
                          </h3>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-sm font-bold text-rose-800">
                          <Droplets className="h-4 w-4" aria-hidden />
                          Blood: {sharedOverview.emergency_profile.blood_group || "Not set"}
                        </span>
                      </div>

                      {sharedOverview.emergency_profile.allergies?.length ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {sharedOverview.emergency_profile.allergies.map((a, idx) => (
                            <span
                              key={`${a.name}-${idx}`}
                              className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-800 ring-1 ring-red-200"
                            >
                              Allergy: {a.name}
                              {a.severity ? ` (${a.severity})` : ""}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {sharedOverview.emergency_profile.current_medicines?.length ? (
                        <p className="mt-3 text-xs text-slate-600">
                          <strong>Active medicines:</strong>{" "}
                          {sharedOverview.emergency_profile.current_medicines
                            .map((m) => m.brand_name)
                            .join(", ")}
                        </p>
                      ) : null}

                      {sharedOverview.emergency_profile.emergency_contacts?.length ? (
                        <div className="mt-4 grid gap-2 sm:grid-cols-2">
                          {sharedOverview.emergency_profile.emergency_contacts.map((c, idx) => (
                            <div
                              key={`${c.name}-${idx}`}
                              className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                            >
                              <div>
                                <p className="text-xs font-semibold text-slate-900">{c.name}</p>
                                <p className="text-[11px] text-slate-500">
                                  {[c.relation, c.phone].filter(Boolean).join(" · ")}
                                </p>
                              </div>
                              {c.phone ? (
                                <a
                                  href={`tel:${c.phone}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                                  aria-label={`Call ${c.name}`}
                                >
                                  <Phone className="h-3.5 w-3.5" aria-hidden />
                                </a>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Profile & Allergies */}
                  {sharedOverview.profile ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <UserCheck className="h-5 w-5 text-claro-blue" aria-hidden />
                        <h3 className="text-base font-semibold">Profile & Allergies</h3>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-3 text-sm text-slate-700">
                        {sharedOverview.profile.identity.blood_group ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 font-semibold text-rose-700">
                            <Droplets className="h-3.5 w-3.5" aria-hidden />
                            Blood: {sharedOverview.profile.identity.blood_group}
                          </span>
                        ) : null}
                        {sharedOverview.profile.identity.age ? (
                          <span className="rounded-full bg-slate-100 px-3 py-1">
                            {sharedOverview.profile.identity.age} yrs
                          </span>
                        ) : null}
                        {sharedOverview.profile.identity.location ? (
                          <span className="rounded-full bg-slate-100 px-3 py-1">
                            {sharedOverview.profile.identity.location}
                          </span>
                        ) : null}
                      </div>

                      {sharedOverview.profile.allergies.length ? (
                        <div className="mt-4">
                          <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                            Allergies
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {sharedOverview.profile.allergies.map((a, idx) => (
                              <span
                                key={`${a.name}-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800 ring-1 ring-rose-200"
                              >
                                <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                                {a.name}
                                {a.severity ? ` (${a.severity})` : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {sharedOverview.profile.known_conditions.length ? (
                        <div className="mt-4">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Known conditions
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {sharedOverview.profile.known_conditions.map((c, idx) => (
                              <span
                                key={`${c.name}-${idx}`}
                                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                              >
                                {c.name}
                                {c.status ? ` · ${c.status}` : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {sharedOverview.profile.emergency_contacts.length ? (
                        <div className="mt-4 grid gap-2 sm:grid-cols-2">
                          {sharedOverview.profile.emergency_contacts.map((c, idx) => (
                            <div
                              key={`${c.name}-${idx}`}
                              className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                            >
                              <div>
                                <p className="text-xs font-semibold text-slate-900">{c.name}</p>
                                <p className="text-[11px] text-slate-500">
                                  {[c.relation, c.phone].filter(Boolean).join(" · ")}
                                </p>
                              </div>
                              {c.phone ? (
                                <a
                                  href={`tel:${c.phone}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                                  aria-label={`Call ${c.name}`}
                                >
                                  <Phone className="h-3.5 w-3.5" aria-hidden />
                                </a>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Medicines */}
                  {sharedOverview.medications ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <Pill className="h-5 w-5 text-claro-blue" aria-hidden />
                        <h3 className="text-base font-semibold">Medicines</h3>
                      </div>

                      {sharedOverview.medications.mismatch_flags.length ? (
                        <div className="mt-3 space-y-1.5">
                          {sharedOverview.medications.mismatch_flags.map((flag) => (
                            <div
                              key={flag}
                              className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900"
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
                              {humanizeFlag(flag)}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {sharedOverview.medications.warnings.length ? (
                        <div className="mt-3 space-y-2">
                          {sharedOverview.medications.warnings.map((w, idx) => (
                            <div
                              key={`${w.title}-${idx}`}
                              className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900"
                            >
                              <strong className="uppercase">{w.severity}:</strong> {w.title} —{" "}
                              {w.message}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                            Active today ({sharedOverview.medications.active.length})
                          </p>
                          <div className="mt-2 space-y-2">
                            {sharedOverview.medications.active.length ? (
                              sharedOverview.medications.active.map((m) => (
                                <div
                                  key={m.id}
                                  className="rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                                >
                                  <p className="text-sm font-semibold text-slate-900">
                                    {m.brand_name}{" "}
                                    <span className="font-normal text-slate-500">{m.strength}</span>
                                  </p>
                                  <p className="text-xs text-slate-600">
                                    {[m.dosage, m.frequency, m.timing].filter(Boolean).join(" · ") ||
                                      m.purpose}
                                  </p>
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-slate-500">No active medicines.</p>
                            )}
                          </div>
                        </div>

                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Past / Stopped / Expired ({sharedOverview.medications.past.length})
                          </p>
                          <div className="mt-2 space-y-2">
                            {sharedOverview.medications.past.length ? (
                              sharedOverview.medications.past.map((m) => (
                                <div
                                  key={m.id}
                                  className="rounded-2xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5 opacity-80"
                                >
                                  <p className="text-sm font-medium text-slate-700">
                                    {m.brand_name}{" "}
                                    <span className="text-xs text-slate-400">
                                      ({m.user_status.replaceAll("_", " ")})
                                    </span>
                                  </p>
                                  {m.user_reason ? (
                                    <p className="text-xs text-slate-500">{m.user_reason}</p>
                                  ) : null}
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-slate-500">No past medicines recorded.</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </section>
                  ) : null}

                  {/* Lab Reports (active + collapsible archived) */}
                  {sharedOverview.reports ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <FileHeart className="h-5 w-5 text-claro-mint" aria-hidden />
                        <h3 className="text-base font-semibold">Lab Reports</h3>
                      </div>
                      <div className="mt-3 space-y-2.5">
                        {sharedOverview.reports.active.length ? (
                          sharedOverview.reports.active.map((r) => (
                            <div
                              key={r.id}
                              className="rounded-2xl border border-slate-100 bg-slate-50 p-4"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-slate-900">
                                  {r.document_title}
                                </p>
                                <span
                                  className={cn(
                                    "rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1",
                                    statusPillClasses(r.health_status)
                                  )}
                                >
                                  {r.health_score !== null ? `${r.health_score}/100 · ` : ""}
                                  {r.health_status.replaceAll("_", " ")}
                                </span>
                              </div>
                              {r.overall_summary ? (
                                <p className="mt-1.5 text-xs leading-5 text-slate-600">
                                  {r.overall_summary}
                                </p>
                              ) : null}
                            </div>
                          ))
                        ) : (
                          <p className="text-sm text-slate-500">No current lab reports shared.</p>
                        )}
                      </div>

                      {sharedOverview.reports.archived.length ? (
                        <details className="mt-4 rounded-2xl border border-slate-100 bg-slate-50/50 px-4 py-3">
                          <summary className="cursor-pointer text-xs font-semibold text-slate-500">
                            Earlier / Archived Reports ({sharedOverview.reports.archived.length})
                          </summary>
                          <ul className="mt-2 divide-y divide-slate-100">
                            {sharedOverview.reports.archived.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between py-2 text-xs text-slate-600"
                              >
                                <span>
                                  {r.document_title}
                                  {r.source_date ? ` · ${formatLocalDate(r.source_date)}` : ""}
                                </span>
                                <span>
                                  {r.health_score !== null ? `${r.health_score}/100` : r.health_status}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Trends */}
                  {sharedOverview.trends && sharedOverview.trends.length ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <TrendingUp className="h-5 w-5 text-claro-blue" aria-hidden />
                        <h3 className="text-base font-semibold">Health Trends</h3>
                      </div>
                      <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {sharedOverview.trends.map((t, idx) => (
                          <div
                            key={`${t.biomarker}-${idx}`}
                            className="rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-3"
                          >
                            <p className="text-xs font-semibold text-slate-900">{t.biomarker}</p>
                            <p className="mt-1 text-lg font-bold text-slate-900">
                              {t.latest_value}{" "}
                              <span className="text-xs font-normal text-slate-500">{t.unit}</span>
                            </p>
                            <span
                              className={cn(
                                "mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1",
                                statusPillClasses(t.label)
                              )}
                            >
                              {t.label.replaceAll("_", " ")}
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : null}

                  {/* Daily Progress & Symptoms */}
                  {(sharedOverview.weekly_progress || sharedOverview.symptoms) ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <Activity className="h-5 w-5 text-emerald-600" aria-hidden />
                        <h3 className="text-base font-semibold">Daily Progress & Symptoms</h3>
                      </div>

                      {sharedOverview.weekly_progress?.mismatch_messages?.length ? (
                        <div className="mt-3 space-y-1.5">
                          {sharedOverview.weekly_progress.mismatch_messages.map((msg) => (
                            <div
                              key={msg}
                              className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"
                            >
                              {msg}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {sharedOverview.weekly_progress ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {sharedOverview.weekly_progress.improved.map((item) => (
                            <span
                              key={`imp-${item.metric}`}
                              className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"
                            >
                              Improved: {item.metric} ({item.current}
                              {item.unit})
                            </span>
                          ))}
                          {sharedOverview.weekly_progress.needs_attention.map((item) => (
                            <span
                              key={`att-${item.metric}`}
                              className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800"
                            >
                              Watch: {item.metric} ({item.current}
                              {item.unit})
                            </span>
                          ))}
                        </div>
                      ) : null}

                      {sharedOverview.symptoms && sharedOverview.symptoms.length ? (
                        <div className="mt-4 space-y-2">
                          {sharedOverview.symptoms.slice(0, 6).map((s) => (
                            <div
                              key={s.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-sm"
                            >
                              <div>
                                <p className="font-semibold text-slate-900">
                                  {s.symptom}{" "}
                                  <span className="text-xs font-normal text-slate-500">
                                    · {s.ended_at ? "Resolved" : "Ongoing"}
                                  </span>
                                </p>
                                <p className="text-xs text-slate-500">
                                  {formatLocalDate(s.started_at)}
                                  {s.pain_level !== null ? ` · Pain ${s.pain_level}/10` : ""}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1",
                                  statusPillClasses(s.severity)
                                )}
                              >
                                {s.severity}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {/* Daily Journal (previously returned by backend but never rendered!) */}
                  {sharedOverview.journal && sharedOverview.journal.length ? (
                    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                      <div className="flex items-center gap-2 text-slate-900">
                        <BookOpen className="h-5 w-5 text-claro-blue" aria-hidden />
                        <h3 className="text-base font-semibold">Recent Daily Journal</h3>
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {sharedOverview.journal.slice(0, 6).map((entry, idx) => (
                          <div
                            key={`${entry.entry_date}-${idx}`}
                            className="rounded-2xl border border-slate-100 bg-slate-50 p-4"
                          >
                            <p className="text-xs font-semibold text-slate-900">
                              {entry.title || formatLocalDate(entry.entry_date)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {[
                                formatLocalDate(entry.entry_date),
                                entry.mood !== null ? `Mood ${entry.mood}/10` : null,
                                entry.sleep_hours ? `${entry.sleep_hours}h sleep` : null,
                                entry.water_ml ? `${entry.water_ml}ml` : null
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                            {(entry.systolic_bp || entry.blood_sugar_mg_dl) ? (
                              <p className="mt-1 text-[11px] font-semibold text-slate-700">
                                {[
                                  entry.systolic_bp && entry.diastolic_bp
                                    ? `BP ${entry.systolic_bp}/${entry.diastolic_bp}`
                                    : null,
                                  entry.blood_sugar_mg_dl
                                    ? `Sugar ${entry.blood_sugar_mg_dl} mg/dL`
                                    : null
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            ) : null}
                            {entry.notes ? (
                              <p className="mt-1.5 text-xs leading-5 text-slate-600">
                                {entry.notes}
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </section>
                  ) : null}

                  {/* Shared Doctor Summary */}
                  {sharedOverview.doctor_summary ? (
                    <section className="rounded-3xl border border-blue-200/80 bg-blue-50/40 p-6 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-slate-900">
                          <Stethoscope className="h-5 w-5 text-claro-blue" aria-hidden />
                          <h3 className="text-base font-semibold">
                            {sharedOverview.doctor_summary.title}
                          </h3>
                        </div>
                        {sharedOverview.doctor_summary.narrative?.executive_brief ? (
                          <ReadAloudButton
                            text={sharedOverview.doctor_summary.narrative.executive_brief}
                          />
                        ) : null}
                      </div>
                      {sharedOverview.doctor_summary.narrative?.executive_brief ? (
                        <p className="mt-3 text-sm leading-6 text-slate-700">
                          {sharedOverview.doctor_summary.narrative.executive_brief}
                        </p>
                      ) : null}
                      {sharedOverview.doctor_summary.questions_for_doctor.length ? (
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-700">
                          {sharedOverview.doctor_summary.questions_for_doctor.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ul>
                      ) : null}
                    </section>
                  ) : null}

                  {PERMISSION_META.some(
                    (p) => !sharedOverview.allowed_permissions.includes(p.key)
                  ) ? (
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Lock className="h-3.5 w-3.5" aria-hidden />
                      Hidden by {sharedOverview.owner_name}:{" "}
                      {PERMISSION_META.filter(
                        (p) => !sharedOverview.allowed_permissions.includes(p.key)
                      )
                        .map((p) => p.label)
                        .join(", ")}
                      .
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : sharedList.length ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {sharedList.map((person) => (
                <button
                  key={person.membership_id}
                  type="button"
                  onClick={() => void openSharedPerson(person.membership_id)}
                  className="flex flex-col rounded-3xl border border-slate-200/80 bg-white p-6 text-left shadow-sm transition hover:border-claro-blue/50 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-base font-bold text-emerald-700">
                        {initials(person.owner_name)}
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          {person.owner_name}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {person.circle_name} · {ROLE_LABELS[person.role]}
                        </p>
                      </div>
                    </div>
                    {person.latest_health_score !== null ? (
                      <div className="rounded-2xl bg-blue-50 px-3 py-1.5 text-center">
                        <p className="text-[10px] font-semibold uppercase text-claro-blue">Score</p>
                        <p className="text-lg font-bold leading-tight text-claro-blue">
                          {person.latest_health_score}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {person.blood_group ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                        <Droplets className="h-3 w-3" aria-hidden />
                        {person.blood_group}
                      </span>
                    ) : null}
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      {person.allowed_permissions.length} areas shared
                    </span>
                    {person.urgent_alert_count > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                        <AlertTriangle className="h-3 w-3" aria-hidden />
                        {person.urgent_alert_count} alert{person.urgent_alert_count > 1 ? "s" : ""}
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-4 text-xs font-semibold text-claro-blue">
                    View shared health overview →
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No shared profiles yet"
              message="When a family member or loved one invites you to their Care Circle and you accept, their live permission-controlled health overview will appear here."
            />
          )}
        </div>
      ) : null}

      {/* TAB 3: DOCTOR SUMMARY */}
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
                  <CopyQuestionsButton
                    questions={activeSummary.questions_for_doctor}
                    label="Copy Questions"
                  />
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
                          {a.name}
                          {a.severity ? ` (${a.severity})` : ""}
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
                      <li key={`${idx}-${finding}`} className="flex items-start gap-2">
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
                  {activeSummary.summary_payload.narrative?.active_medication_review ? (
                    <p className="mt-1.5 text-xs leading-5 text-slate-600">
                      {activeSummary.summary_payload.narrative.active_medication_review}
                    </p>
                  ) : null}
                  <ul className="mt-2.5 space-y-1.5 text-sm text-slate-800">
                    {(activeSummary.summary_payload.active_medicines ?? []).map((m, idx) => (
                      <li key={`${m.brand_name}-${idx}`}>
                        <strong>{m.brand_name}</strong>{" "}
                        {m.strength ? <span className="text-slate-500">{m.strength}</span> : null}
                        {m.frequency ? <span className="text-xs text-slate-500"> · {m.frequency}</span> : null}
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
                  {(activeSummary.summary_payload.past_medicines ?? []).length ? (
                    <div className="mt-3 border-t border-slate-200/70 pt-2.5">
                      <p className="text-[11px] font-semibold uppercase text-slate-400">
                        Past / Stopped / Expired
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {activeSummary.summary_payload.past_medicines
                          ?.map((m) => `${m.brand_name} (${(m.user_status ?? "past").replaceAll("_", " ")})`)
                          .join(" · ")}
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-5">
                <h4 className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <Stethoscope className="h-4 w-4 text-emerald-700" aria-hidden />
                  Questions to Ask Your Doctor
                </h4>
                <ol className="mt-3 space-y-2 text-sm text-slate-800">
                  {activeSummary.questions_for_doctor.map((question, idx) => (
                    <li key={`${idx}-${question}`} className="flex gap-2.5">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className="leading-6">{question}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </article>
          ) : (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-10 text-center shadow-sm">
              <Stethoscope className="mx-auto h-10 w-10 text-claro-blue" aria-hidden />
              <h3 className="mt-3 text-lg font-semibold text-slate-900">
                Ready for your next appointment
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-slate-600">
                Generate a single, printable summary that highlights your active reports, allergies, current vs past medicines, and smart questions to ask your doctor.
              </p>
              <button
                type="button"
                disabled={generatingSummary}
                onClick={() => void handleGenerateSummary()}
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                <Sparkles className="h-4 w-4" aria-hidden />
                Generate AI Summary
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 4: EMERGENCY CARD */}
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
                <Link
                  href="/profile"
                  className="text-xs font-semibold text-claro-blue hover:underline"
                >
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
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Active Medicines
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {emergencyPreview.current_medicines?.length
                      ? `${emergencyPreview.current_medicines.length} active`
                      : "None active"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    Emergency Contacts
                  </p>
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
                    placeholder="e.g., Travel Wallet Card"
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
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60"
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
                    className="flex flex-col gap-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:flex-row sm:items-center print:border-2 print:border-slate-300 print:shadow-none"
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
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden />
                          Expires {formatDateTime(share.expires_at)}
                        </span>
                        <span>
                          {share.last_accessed_at
                            ? `Last scanned ${formatDateTime(share.last_accessed_at)}`
                            : "Not scanned yet"}
                        </span>
                      </div>
                      <p className="break-all rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                        {fullPublicUrl}
                      </p>
                      <div className="flex flex-wrap gap-2 print:hidden">
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(`em-${share.token}`, fullPublicUrl, "Emergency link")
                          }
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {copiedId === `em-${share.token}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden />
                          )}
                          Copy Link
                        </button>
                        <a
                          href={publicPath}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-claro-blue hover:bg-blue-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          Open Card
                        </a>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden />
                          Print
                        </button>
                        <button
                          type="button"
                          onClick={() => setRevokeShareTarget(share)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50"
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
              <p className="mt-2 text-sm font-semibold text-slate-800">
                No active emergency QR cards yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Generate one above to get a real scannable QR code you can download, print, or scan without signing in.
              </p>
            </div>
          )}

          {pastShares.length ? (
            <details className="rounded-3xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm print:hidden">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-500">
                Past / Revoked Emergency Cards ({pastShares.length})
              </summary>
              <ul className="mt-3 divide-y divide-slate-100">
                {pastShares.map((s) => (
                  <li
                    key={s.token}
                    className="flex items-center justify-between py-2 text-xs text-slate-500"
                  >
                    <span>{s.label}</span>
                    <span>
                      {!s.is_active ? "Revoked" : "Expired"} · {formatLocalDate(s.expires_at)}
                    </span>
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
              placeholder="e.g., Family Care Circle"
              value={circleName}
              onChange={(e) => setCircleName(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Short Description (optional)">
            <textarea
              className="min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 focus:border-claro-blue focus:outline-none focus-visible:outline-none"
              placeholder="People I trust with key health updates."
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
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {savingCircle ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {editingCircle ? "Save Changes" : "Create Circle"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={`Invite to ${activeCircle?.name ?? "Care Circle"}`}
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
              onChange={(e) => handleRoleChange(e.target.value as Exclude<RoleKey, "owner">)}
            >
              <option value="parent">Parent</option>
              <option value="child">Child</option>
              <option value="caregiver">Caregiver / Partner</option>
              <option value="doctor">Doctor</option>
              <option value="emergency_contact">Emergency Contact</option>
            </select>
          </FormField>
          <div className="rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-700">
              Choose what they can see (editable anytime):
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PERMISSION_META.map((perm) => {
                const active = invitePerms.includes(perm.key);
                return (
                  <button
                    key={perm.key}
                    type="button"
                    onClick={() => toggleInvitePerm(perm.key)}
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
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-claro-blue px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {sendingInvite ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Create & Copy Invite Link
            </button>
          </div>
        </form>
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
        message={`Archive "${archiveCircleTarget?.name ?? "this circle"}"? It will be hidden from your active list while preserving its audit history.`}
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
