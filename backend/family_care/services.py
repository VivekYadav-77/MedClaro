from __future__ import annotations

from datetime import timedelta
import json
import logging
import secrets

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from ai_services.gemini_config import GEMINI_MODULES
from daily_health.models import JournalEntry, LifestylePlan, SymptomLog
from daily_health.services import compute_weekly_progress
from documents.models import MedicalDocument
from health_profiles.models import HealthProfile
from health_trends.models import TrendInsight
from medication_intelligence.models import Medication, MedicationWarning
from report_analysis.models import ReportAnalysis
from report_analysis.serializers import compute_report_freshness

from .models import (
    DoctorSummary,
    EmergencyProfileShare,
    FamilyAccessAudit,
    FamilyCircle,
    FamilyInvitation,
    FamilyMembership,
    PermissionGrant,
)


logger = logging.getLogger(__name__)
PROMPT_VERSION = "doctor-summary-v2-gemini"
FAMILY_ASSISTANT_PROMPT_VERSION = "family-assistant-v1-gemini"

FAMILY_AI_URGENT_TERMS = {
    "chest pain",
    "trouble breathing",
    "shortness of breath",
    "overdose",
    "fainting",
    "unconscious",
    "stroke",
    "severe allergic reaction",
    "anaphylaxis",
    "suicide",
    "emergency",
    "urgent",
}

FAMILY_ASSISTANT_SYSTEM_INSTRUCTION = (
    "You are MedClaro helping a trusted family member or caregiver understand a loved one's "
    "shared health records clearly and quickly.\n"
    "Rules:\n"
    "1. MATCH THE USER'S REQUESTED LENGTH & TONE. If they ask for 'short', 'quick', 'simple', "
    "or 'in 3 lines', give a crisp, scannable answer in everyday words with zero filler.\n"
    "2. STRICT PERMISSION BOUNDARY. You may ONLY discuss sections present in `shared_data`. "
    "If the user asks about anything listed in `hidden_sections`, politely say that section "
    "isn't currently shared with them and NEVER guess or invent values.\n"
    "3. SEPARATE ACTIVE VS. HISTORICAL. Treat `active_today` (current reports, active medicines, "
    "ongoing symptoms) as current status, and `historical_archive` (superseded reports, finished/"
    "stopped/expired medicines, resolved symptoms) strictly as past history.\n"
    "4. SAFETY FIRST. Clearly flag any critical/high medication warning (especially allergy conflicts) "
    "and any mismatch flags (`taking_expired_rx`, `stopped_for_side_effect`, "
    "`feels_worse_despite_stable_metrics`, `feels_better_despite_worsening_metrics`).\n"
    "5. Use the loved one's name naturally, cite exact values/medicine names, and never diagnose, "
    "prescribe, or tell them to change/stop a dose."
)

DOCTOR_SUMMARY_SYSTEM_INSTRUCTION = (
    "You are MedClaro preparing a concise, accurate, doctor-ready pre-visit health brief "
    "from a patient's real records. Rules:\n"
    "1. Separate active items today (`active_reports`, `active_medicines`, `ongoing_symptoms`) "
    "from historical items (`archived_reports`, `past_medicines`, `resolved_symptoms`). "
    "Never list a completed, stopped, or expired medicine as currently taken.\n"
    "2. Highlight any allergy matches, high/critical medication warnings, or mismatch flags "
    "(e.g., taking an expired prescription, stopped for side effects, feeling worse despite steady numbers).\n"
    "3. Keep language plain, calm, factual, and scannable for both the patient and a busy clinician.\n"
    "4. Never diagnose, prescribe, or recommend changing doses."
)

ROLE_DEFAULT_PERMISSIONS = {
    FamilyMembership.Role.OWNER: [
        PermissionGrant.Permission.PROFILE,
        PermissionGrant.Permission.REPORTS,
        PermissionGrant.Permission.TRENDS,
        PermissionGrant.Permission.MEDICATIONS,
        PermissionGrant.Permission.SYMPTOMS,
        PermissionGrant.Permission.JOURNAL,
        PermissionGrant.Permission.CARE_SCHEDULE,
        PermissionGrant.Permission.WEARABLES,
        PermissionGrant.Permission.DOCTOR_SUMMARY,
        PermissionGrant.Permission.EMERGENCY_PROFILE,
    ],
    FamilyMembership.Role.PARENT: [
        PermissionGrant.Permission.PROFILE,
        PermissionGrant.Permission.REPORTS,
        PermissionGrant.Permission.MEDICATIONS,
        PermissionGrant.Permission.SYMPTOMS,
        PermissionGrant.Permission.EMERGENCY_PROFILE,
    ],
    FamilyMembership.Role.CHILD: [
        PermissionGrant.Permission.PROFILE,
        PermissionGrant.Permission.EMERGENCY_PROFILE,
    ],
    FamilyMembership.Role.DOCTOR: [
        PermissionGrant.Permission.PROFILE,
        PermissionGrant.Permission.REPORTS,
        PermissionGrant.Permission.TRENDS,
        PermissionGrant.Permission.MEDICATIONS,
        PermissionGrant.Permission.SYMPTOMS,
        PermissionGrant.Permission.CARE_SCHEDULE,
        PermissionGrant.Permission.DOCTOR_SUMMARY,
    ],
    FamilyMembership.Role.CAREGIVER: [
        PermissionGrant.Permission.PROFILE,
        PermissionGrant.Permission.MEDICATIONS,
        PermissionGrant.Permission.SYMPTOMS,
        PermissionGrant.Permission.CARE_SCHEDULE,
        PermissionGrant.Permission.WEARABLES,
        PermissionGrant.Permission.EMERGENCY_PROFILE,
    ],
    FamilyMembership.Role.EMERGENCY_CONTACT: [
        PermissionGrant.Permission.EMERGENCY_PROFILE,
    ],
}

ALL_PERMISSIONS = [choice[0] for choice in PermissionGrant.Permission.choices]


class DoctorSummaryNarrativeSchema(BaseModel):
    executive_brief: str = Field(
        description="2-3 clear sentences summarizing overall current health status, active conditions, and key focus for the visit."
    )
    priority_findings: list[str] = Field(
        description="3-5 concrete findings citing actual lab values, warnings, allergies, or mismatch flags."
    )
    active_medication_review: str = Field(
        description="1-2 concise sentences summarizing currently active medicines and clearly distinguishing any past/stopped/expired prescriptions."
    )
    daily_progress_note: str = Field(
        description="1-2 concise sentences noting weekly daily-health changes, ongoing symptoms, or subjective vs metric mismatches."
    )
    questions_for_doctor: list[str] = Field(
        description="4-5 specific, personalized questions grounded in the patient's real records to ask at the appointment."
    )


@transaction.atomic
def create_family_circle(owner, name: str, description: str = "") -> FamilyCircle:
    circle = FamilyCircle.objects.create(owner=owner, name=name, description=description)
    membership = FamilyMembership.objects.create(
        circle=circle,
        user=owner,
        display_name=owner.get_username(),
        email=getattr(owner, "email", ""),
        role=FamilyMembership.Role.OWNER,
        status=FamilyMembership.Status.ACTIVE,
        invited_by=owner,
        accepted_at=timezone.now(),
    )
    _grant_defaults(membership, owner)
    _audit(owner, circle, membership, "circle_created", "Family care circle created.")
    return circle


PERMISSION_PRESETS = {
    "emergency_only": [PermissionGrant.Permission.EMERGENCY_PROFILE],
    "caregiver": ROLE_DEFAULT_PERMISSIONS[FamilyMembership.Role.CAREGIVER],
    "doctor_visit": ROLE_DEFAULT_PERMISSIONS[FamilyMembership.Role.DOCTOR],
    "full_family": list(ALL_PERMISSIONS),
    "pause_all": [],
}


@transaction.atomic
def invite_member(circle: FamilyCircle, actor, data: dict) -> FamilyInvitation:
    normalized_email = data.get("email", "").strip().lower()
    if normalized_email:
        duplicate = circle.memberships.filter(
            email__iexact=normalized_email,
            status__in=[FamilyMembership.Status.INVITED, FamilyMembership.Status.ACTIVE],
        ).exists()
        if duplicate:
            raise ValueError(
                f"{normalized_email} is already invited or active in this care circle."
            )

    membership = FamilyMembership.objects.create(
        circle=circle,
        display_name=data["display_name"],
        email=normalized_email,
        role=data["role"],
        status=FamilyMembership.Status.INVITED,
        invited_by=actor,
    )
    custom_permissions = data.get("permissions")
    if custom_permissions is not None:
        _grant_permissions(membership, actor, custom_permissions)
    else:
        _grant_defaults(membership, actor)
    invitation = FamilyInvitation.objects.create(
        circle=circle,
        membership=membership,
        expires_at=timezone.now() + timedelta(days=data.get("expires_in_days", 14)),
    )
    request_mutual = bool(data.get("request_mutual", False))
    _audit(
        actor,
        circle,
        membership,
        "member_invited",
        f"Invited {membership.display_name}.",
        metadata={"request_mutual": request_mutual},
    )
    return invitation


def get_pending_invitations_for_user(user) -> list[FamilyInvitation]:
    email = (getattr(user, "email", "") or "").strip()
    if not email:
        return []
    now = timezone.now()
    return list(
        FamilyInvitation.objects.filter(
            status=FamilyInvitation.Status.PENDING,
            expires_at__gt=now,
            membership__email__iexact=email,
            membership__user__isnull=True,
            membership__status=FamilyMembership.Status.INVITED,
        )
        .select_related("circle", "circle__owner", "membership", "membership__invited_by")
        .prefetch_related("membership__permission_grants")
        .order_by("-created_at")
    )


def preview_invitation(invitation: FamilyInvitation) -> dict:
    circle = invitation.circle
    membership = invitation.membership
    inviter = membership.invited_by or circle.owner
    allowed_permissions = list(
        membership.permission_grants.filter(is_allowed=True)
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))
        .values_list("permission", flat=True)
    )
    is_expired = invitation.expires_at <= timezone.now()
    invite_event = (
        membership.audit_events.filter(action="member_invited")
        .order_by("-created_at")
        .first()
    )
    request_mutual = bool((invite_event.metadata or {}).get("request_mutual")) if invite_event else False
    return {
        "token": invitation.token,
        "status": FamilyInvitation.Status.EXPIRED if is_expired and invitation.status == FamilyInvitation.Status.PENDING else invitation.status,
        "is_expired": is_expired,
        "expires_at": invitation.expires_at,
        "circle_name": circle.name,
        "circle_description": circle.description,
        "invited_by_name": _display_name_for_user(inviter),
        "member_display_name": membership.display_name,
        "role": membership.role,
        "email": membership.email,
        "allowed_permissions": allowed_permissions,
        "request_mutual": request_mutual,
    }


@transaction.atomic
def accept_invitation(
    invitation: FamilyInvitation,
    user,
    share_back: bool = False,
    share_back_preset: str | None = None,
    share_back_permissions: list[str] | None = None,
) -> tuple[FamilyMembership, FamilyMembership | None]:
    if invitation.status == FamilyInvitation.Status.REVOKED:
        raise ValueError("This invitation has been revoked.")
    if invitation.expires_at <= timezone.now():
        invitation.status = FamilyInvitation.Status.EXPIRED
        invitation.save(update_fields=["status"])
        raise ValueError("This invitation has expired.")
    if invitation.status != FamilyInvitation.Status.PENDING:
        raise ValueError("This invitation is no longer pending.")
    if invitation.circle.owner_id == user.id:
        raise ValueError("You cannot accept an invitation to your own care circle.")
    invited_email = (invitation.membership.email or "").strip().lower()
    user_email = (getattr(user, "email", "") or "").strip().lower()
    if invited_email and user_email and invited_email != user_email:
        raise ValueError(
            f"This invitation was sent to {invited_email}. Please sign in with that email to accept."
        )

    invitation.status = FamilyInvitation.Status.ACCEPTED
    invitation.accepted_at = timezone.now()
    invitation.save(update_fields=["status", "accepted_at"])
    membership = invitation.membership
    membership.user = user
    membership.status = FamilyMembership.Status.ACTIVE
    membership.accepted_at = timezone.now()
    membership.save(update_fields=["user", "status", "accepted_at", "updated_at"])
    _audit(
        user,
        invitation.circle,
        membership,
        "invitation_accepted",
        f"{_display_name_for_user(user)} accepted invitation to {invitation.circle.name}.",
    )

    reciprocal_membership = None
    if share_back:
        reciprocal_membership = _enable_reciprocal_membership(
            sharer=user,
            recipient=invitation.circle.owner,
            preset=share_back_preset or "full_family",
            permissions=share_back_permissions,
            role=_reciprocal_role_for(membership.role),
        )
    return membership, reciprocal_membership


@transaction.atomic
def enable_share_back(
    incoming_membership: FamilyMembership,
    user,
    preset: str = "full_family",
    permissions: list[str] | None = None,
) -> FamilyMembership:
    if incoming_membership.user_id != user.id or incoming_membership.status != FamilyMembership.Status.ACTIVE:
        raise PermissionError("You do not have an active connection with this person.")
    recipient = incoming_membership.circle.owner
    if recipient.id == user.id:
        raise ValueError("Cannot share back with yourself.")
    return _enable_reciprocal_membership(
        sharer=user,
        recipient=recipient,
        preset=preset,
        permissions=permissions,
        role=_reciprocal_role_for(incoming_membership.role),
    )


def _reciprocal_role_for(incoming_role: str) -> str:
    mapping = {
        FamilyMembership.Role.PARENT: FamilyMembership.Role.CHILD,
        FamilyMembership.Role.CHILD: FamilyMembership.Role.PARENT,
        FamilyMembership.Role.CAREGIVER: FamilyMembership.Role.CAREGIVER,
        FamilyMembership.Role.EMERGENCY_CONTACT: FamilyMembership.Role.EMERGENCY_CONTACT,
    }
    return mapping.get(incoming_role, FamilyMembership.Role.CAREGIVER)


def _ensure_primary_circle(user) -> FamilyCircle:
    circle = FamilyCircle.objects.filter(owner=user, is_active=True).order_by("created_at").first()
    if circle:
        return circle
    return create_family_circle(
        owner=user,
        name="My Care Circle",
        description="Trusted loved ones sharing health updates with each other.",
    )


def _enable_reciprocal_membership(
    sharer,
    recipient,
    preset: str = "full_family",
    permissions: list[str] | None = None,
    role: str = FamilyMembership.Role.CAREGIVER,
) -> FamilyMembership:
    circle = _ensure_primary_circle(sharer)
    recipient_email = (getattr(recipient, "email", "") or "").strip().lower()
    membership = (
        FamilyMembership.objects.filter(circle=circle, user=recipient)
        .exclude(role=FamilyMembership.Role.OWNER)
        .first()
    )
    if not membership and recipient_email:
        membership = (
            FamilyMembership.objects.filter(circle=circle, email__iexact=recipient_email)
            .exclude(role=FamilyMembership.Role.OWNER)
            .first()
        )
    now = timezone.now()
    if membership:
        membership.user = recipient
        membership.display_name = _display_name_for_user(recipient)
        membership.email = recipient_email or membership.email
        membership.status = FamilyMembership.Status.ACTIVE
        membership.accepted_at = membership.accepted_at or now
        membership.revoked_at = None
        membership.save(
            update_fields=["user", "display_name", "email", "status", "accepted_at", "revoked_at", "updated_at"]
        )
    else:
        membership = FamilyMembership.objects.create(
            circle=circle,
            user=recipient,
            display_name=_display_name_for_user(recipient),
            email=recipient_email,
            role=role,
            status=FamilyMembership.Status.ACTIVE,
            invited_by=sharer,
            accepted_at=now,
        )

    if permissions is not None:
        target_allowed = {p for p in permissions if p in ALL_PERMISSIONS}
    else:
        chosen_preset = preset if preset in PERMISSION_PRESETS else "full_family"
        target_allowed = set(PERMISSION_PRESETS[chosen_preset])

    for perm in ALL_PERMISSIONS:
        PermissionGrant.objects.update_or_create(
            membership=membership,
            permission=perm,
            defaults={
                "is_allowed": perm in target_allowed,
                "granted_by": sharer,
                "expires_at": None,
            },
        )

    _audit(
        sharer,
        circle,
        membership,
        "mutual_share_enabled",
        f"{_display_name_for_user(sharer)} enabled mutual health sharing with {_display_name_for_user(recipient)}.",
        metadata={"permissions": sorted(target_allowed)},
    )
    return membership


@transaction.atomic
def decline_invitation(invitation: FamilyInvitation, user) -> FamilyInvitation:
    if invitation.status != FamilyInvitation.Status.PENDING:
        raise ValueError("This invitation is no longer pending.")
    invited_email = (invitation.membership.email or "").strip().lower()
    user_email = (getattr(user, "email", "") or "").strip().lower()
    if invited_email and user_email and invited_email != user_email:
        raise ValueError(
            f"This invitation was sent to {invited_email}. Only that recipient can decline it."
        )
    invitation.status = FamilyInvitation.Status.REVOKED
    invitation.revoked_at = timezone.now()
    invitation.save(update_fields=["status", "revoked_at"])
    membership = invitation.membership
    membership.status = FamilyMembership.Status.REVOKED
    membership.revoked_at = timezone.now()
    membership.save(update_fields=["status", "revoked_at", "updated_at"])
    membership.permission_grants.update(is_allowed=False)
    _audit(
        user,
        invitation.circle,
        membership,
        "invitation_declined",
        f"{membership.display_name} declined invitation to {invitation.circle.name}.",
    )
    return invitation


@transaction.atomic
def set_member_permission(
    membership: FamilyMembership,
    actor,
    permission: str,
    is_allowed: bool,
    expires_in_days: int | None = None,
) -> PermissionGrant:
    if membership.role == FamilyMembership.Role.OWNER:
        raise ValueError("Owner permissions cannot be modified.")
    if permission not in ALL_PERMISSIONS:
        raise ValueError("Invalid permission key.")

    expires_at = None
    if is_allowed and expires_in_days is not None:
        expires_at = timezone.now() + timedelta(days=expires_in_days)

    grant, _ = PermissionGrant.objects.update_or_create(
        membership=membership,
        permission=permission,
        defaults={
            "is_allowed": is_allowed,
            "granted_by": actor,
            "expires_at": expires_at,
        },
    )
    verb = "Enabled" if is_allowed else "Disabled"
    pretty_perm = permission.replace("_", " ")
    _audit(
        actor,
        membership.circle,
        membership,
        "permission_updated",
        f"{verb} '{pretty_perm}' access for {membership.display_name}.",
        metadata={"permission": permission, "is_allowed": is_allowed},
    )
    return grant


@transaction.atomic
def resend_invitation(
    membership: FamilyMembership,
    actor,
    expires_in_days: int = 14,
) -> FamilyInvitation:
    if membership.role == FamilyMembership.Role.OWNER:
        raise ValueError("Cannot resend an invitation for the circle owner.")
    if membership.status == FamilyMembership.Status.ACTIVE:
        raise ValueError("This member has already accepted and is active.")

    new_token = secrets.token_urlsafe(32)
    new_expiry = timezone.now() + timedelta(days=expires_in_days)
    membership.status = FamilyMembership.Status.INVITED
    membership.revoked_at = None
    membership.save(update_fields=["status", "revoked_at", "updated_at"])

    invitation, _ = FamilyInvitation.objects.update_or_create(
        membership=membership,
        defaults={
            "circle": membership.circle,
            "token": new_token,
            "status": FamilyInvitation.Status.PENDING,
            "expires_at": new_expiry,
            "accepted_at": None,
            "revoked_at": None,
        },
    )
    _audit(
        actor,
        membership.circle,
        membership,
        "invitation_resent",
        f"Refreshed invitation link for {membership.display_name}.",
    )
    return invitation


@transaction.atomic
def apply_permission_preset(
    membership: FamilyMembership,
    actor,
    preset: str,
    expires_in_days: int | None = None,
) -> list[PermissionGrant]:
    if membership.role == FamilyMembership.Role.OWNER:
        raise ValueError("Owner permissions cannot be modified.")
    if preset not in PERMISSION_PRESETS:
        raise ValueError("Unknown permission preset.")

    target_allowed = set(PERMISSION_PRESETS[preset])
    expires_at = None
    if expires_in_days is not None:
        expires_at = timezone.now() + timedelta(days=expires_in_days)

    updated: list[PermissionGrant] = []
    for perm in ALL_PERMISSIONS:
        allowed = perm in target_allowed
        grant, _ = PermissionGrant.objects.update_or_create(
            membership=membership,
            permission=perm,
            defaults={
                "is_allowed": allowed,
                "granted_by": actor,
                "expires_at": expires_at if allowed else None,
            },
        )
        updated.append(grant)

    expiry_note = f" (for {expires_in_days}d)" if expires_in_days and target_allowed else ""
    _audit(
        actor,
        membership.circle,
        membership,
        "permission_preset_applied",
        f"Applied '{preset.replace('_', ' ')}' preset{expiry_note} to {membership.display_name}.",
        metadata={"preset": preset, "expires_in_days": expires_in_days},
    )
    return updated


@transaction.atomic
def leave_shared_circle(membership: FamilyMembership, user) -> FamilyMembership:
    if membership.user_id != user.id or membership.status != FamilyMembership.Status.ACTIVE:
        raise PermissionError("You are not an active member of this care circle.")
    if membership.role == FamilyMembership.Role.OWNER:
        raise ValueError("Circle owners cannot leave their own circle. Archive it instead.")
    membership.status = FamilyMembership.Status.REVOKED
    membership.revoked_at = timezone.now()
    membership.save(update_fields=["status", "revoked_at", "updated_at"])
    membership.permission_grants.update(is_allowed=False)
    _audit(
        user,
        membership.circle,
        membership,
        "member_left",
        f"{_display_name_for_user(user)} left {membership.circle.name}.",
    )
    return membership


@transaction.atomic
def archive_circle(circle: FamilyCircle, actor) -> FamilyCircle:
    circle.is_active = False
    circle.save(update_fields=["is_active", "updated_at"])
    _audit(actor, circle, None, "circle_archived", f"Archived care circle '{circle.name}'.")
    return circle


def get_circle_audit_events(circle: FamilyCircle, category: str = "all"):
    qs = circle.audit_events.all().order_by("-created_at")
    if category == "views":
        return qs.filter(
            action__in=[
                "viewed_shared_profile",
                "previewed_shared_document",
                "asked_ai_about_shared_profile",
            ]
        )
    if category == "ai":
        return qs.filter(action="asked_ai_about_shared_profile")
    if category == "permissions":
        return qs.filter(action__in=["permission_updated", "permission_preset_applied", "mutual_share_enabled"])
    if category == "invites":
        return qs.filter(
            action__in=[
                "member_invited",
                "invitation_accepted",
                "invitation_declined",
                "invitation_resent",
                "membership_revoked",
                "member_left",
            ]
        )
    return qs


@transaction.atomic
def revoke_membership(membership: FamilyMembership, actor) -> FamilyMembership:
    membership.status = FamilyMembership.Status.REVOKED
    membership.revoked_at = timezone.now()
    membership.save(update_fields=["status", "revoked_at", "updated_at"])
    membership.permission_grants.update(is_allowed=False)
    invitation = getattr(membership, "invitation", None)
    if invitation:
        invitation.status = FamilyInvitation.Status.REVOKED
        invitation.revoked_at = timezone.now()
        invitation.save(update_fields=["status", "revoked_at"])
    _audit(actor, membership.circle, membership, "membership_revoked", f"Revoked {membership.display_name}.")
    return membership


def _allowed_permissions_for(membership: FamilyMembership) -> set[str]:
    now = timezone.now()
    return {
        grant.permission
        for grant in membership.permission_grants.all()
        if grant.is_allowed and (grant.expires_at is None or grant.expires_at > now)
    }


def list_shared_with_me(user, request=None) -> list[dict]:
    memberships = (
        FamilyMembership.objects.filter(
            user=user,
            status=FamilyMembership.Status.ACTIVE,
            circle__is_active=True,
        )
        .exclude(circle__owner=user)
        .select_related("circle", "circle__owner", "circle__owner__account")
        .prefetch_related("permission_grants")
        .order_by("circle__owner__username", "-accepted_at")
    )

    items: list[dict] = []
    for membership in memberships:
        owner = membership.circle.owner
        allowed = sorted(_allowed_permissions_for(membership))
        allowed_set = set(allowed)

        latest_score = None
        health_status = None
        urgent_alerts = 0
        last_updated = membership.accepted_at or membership.updated_at
        next_appointment_at = None
        next_appointment_title = None
        due_vaccine_count = 0
        wearable_avg_steps = None

        if PermissionGrant.Permission.REPORTS in allowed_set:
            latest_report = (
                ReportAnalysis.objects.filter(
                    owner=owner,
                    status=ReportAnalysis.ProcessingStatus.COMPLETED,
                )
                .select_related("document")
                .order_by("-document__source_date", "-created_at")
                .first()
            )
            if latest_report:
                latest_score = latest_report.health_score
                health_status = latest_report.health_status
                if latest_report.completed_at and latest_report.completed_at > last_updated:
                    last_updated = latest_report.completed_at

        if PermissionGrant.Permission.MEDICATIONS in allowed_set:
            urgent_alerts += MedicationWarning.objects.filter(
                analysis__owner=owner,
                severity__in=[
                    MedicationWarning.Severity.HIGH,
                    MedicationWarning.Severity.CRITICAL,
                ],
                analysis__is_expired=False,
            ).count()

        if PermissionGrant.Permission.SYMPTOMS in allowed_set:
            urgent_alerts += SymptomLog.objects.filter(
                owner=owner,
                ended_at__isnull=True,
                doctor_consultation_recommended=True,
            ).count()

        if PermissionGrant.Permission.CARE_SCHEDULE in allowed_set:
            care_sched = _collect_care_schedule(owner)
            if care_sched["appointments"]:
                next_appointment_at = care_sched["appointments"][0]["appointment_at"]
                next_appointment_title = care_sched["appointments"][0]["title"]
            due_vaccine_count = care_sched["due_or_overdue_count"]

        if PermissionGrant.Permission.WEARABLES in allowed_set:
            wear_info = _collect_wearable_summary(owner)
            wearable_avg_steps = (wear_info.get("weekly_averages") or {}).get("avg_steps")

        profile = getattr(owner, "health_profile", None)
        owner_name = _display_name_for_user(owner)
        items.append(
            {
                "membership_id": membership.id,
                "circle_id": membership.circle_id,
                "circle_name": membership.circle.name,
                "owner_name": owner_name,
                "owner_email": getattr(owner, "email", ""),
                "owner_avatar_url": _avatar_url_for_user(owner, request=request),
                "blood_group": (
                    profile.blood_group
                    if profile and (
                        PermissionGrant.Permission.PROFILE in allowed_set
                        or PermissionGrant.Permission.EMERGENCY_PROFILE in allowed_set
                    )
                    else ""
                ),
                "role": membership.role,
                "allowed_permissions": allowed,
                "latest_health_score": latest_score,
                "health_status": health_status,
                "urgent_alert_count": urgent_alerts,
                "next_appointment_at": next_appointment_at,
                "next_appointment_title": next_appointment_title,
                "due_vaccine_count": due_vaccine_count,
                "wearable_avg_steps": wearable_avg_steps,
                "last_updated": last_updated,
            }
        )
    return items


def list_unified_connections(user, request=None) -> list[dict]:
    """Merge incoming shared profiles and outgoing circle memberships into unified mutual/one-way cards."""
    incoming_items = list_shared_with_me(user, request=request)
    incoming_by_owner_id: dict[int, dict] = {}
    incoming_memberships = (
        FamilyMembership.objects.filter(
            user=user,
            status=FamilyMembership.Status.ACTIVE,
            circle__is_active=True,
        )
        .exclude(circle__owner=user)
        .select_related("circle", "circle__owner")
    )
    membership_owner_map = {m.id: m.circle.owner for m in incoming_memberships}
    for item in incoming_items:
        owner = membership_owner_map.get(item["membership_id"])
        if owner:
            incoming_by_owner_id[owner.id] = item

    outgoing_memberships = list(
        FamilyMembership.objects.filter(
            circle__owner=user,
            circle__is_active=True,
        )
        .exclude(role=FamilyMembership.Role.OWNER)
        .select_related("circle", "user", "user__account", "invitation")
        .prefetch_related("permission_grants", "audit_events")
        .order_by("-accepted_at", "-created_at")
    )

    connections: dict[str, dict] = {}
    seen_incoming_owner_ids: set[int] = set()
    now = timezone.now()

    for mem in outgoing_memberships:
        if mem.user_id:
            key = f"user:{mem.user_id}"
        elif mem.email:
            key = f"email:{mem.email.lower()}"
        else:
            key = f"mem:{mem.id}"

        inv = None
        try:
            inv = mem.invitation
        except FamilyInvitation.DoesNotExist:
            inv = None
        inv_pending = bool(inv and inv.status == FamilyInvitation.Status.PENDING)
        inv_expired = bool(
            inv and (
                inv.status == FamilyInvitation.Status.EXPIRED
                or (inv_pending and inv.expires_at <= now)
            )
        )
        last_view = (
            mem.audit_events.filter(action="viewed_shared_profile")
            .order_by("-created_at")
            .values_list("created_at", flat=True)
            .first()
        )
        invite_ev = (
            mem.audit_events.filter(action="member_invited")
            .order_by("-created_at")
            .first()
        )
        request_mutual = bool((invite_ev.metadata or {}).get("request_mutual")) if invite_ev else False

        grant_rows = list(mem.permission_grants.all())
        expiry_values = [
            g.expires_at for g in grant_rows if g.is_allowed and g.expires_at is not None and g.expires_at > now
        ]
        earliest_expiry = min(expiry_values).isoformat() if expiry_values else None
        recipient_avatar_url = _avatar_url_for_user(mem.user, request=request) if mem.user else None

        my_grant = {
            "id": mem.id,
            "circle_id": mem.circle_id,
            "circle_name": mem.circle.name,
            "user": mem.user_id,
            "display_name": mem.display_name,
            "email": mem.email,
            "role": mem.role,
            "status": mem.status,
            "accepted_at": mem.accepted_at,
            "revoked_at": mem.revoked_at,
            "created_at": mem.created_at,
            "invitation_token": inv.token if inv_pending and not inv_expired else None,
            "invitation_status": inv.status if inv else None,
            "invitation_expired": inv_expired,
            "invite_path": f"/family?invite={inv.token}" if inv_pending and not inv_expired else None,
            "last_viewed_at": last_view,
            "earliest_expiry": earliest_expiry,
            "request_mutual": request_mutual,
            "permission_grants": [
                {
                    "id": g.id,
                    "permission": g.permission,
                    "is_allowed": g.is_allowed,
                    "expires_at": g.expires_at,
                    "created_at": g.created_at,
                }
                for g in grant_rows
            ],
        }

        their_grant = None
        if mem.user_id and mem.user_id in incoming_by_owner_id:
            their_grant = incoming_by_owner_id[mem.user_id]
            seen_incoming_owner_ids.add(mem.user_id)

        if mem.status == FamilyMembership.Status.ACTIVE and their_grant:
            direction = "mutual"
        elif their_grant:
            direction = "incoming"
        else:
            direction = "outgoing"

        existing = connections.get(key)
        # Prefer active/invited entry over revoked if duplicate keys exist
        if existing and existing["my_grant_to_them"] and existing["my_grant_to_them"]["status"] == "active":
            continue

        connections[key] = {
            "connection_key": key,
            "direction": direction,
            "other_name": (their_grant["owner_name"] if their_grant else mem.display_name),
            "other_email": (their_grant["owner_email"] if their_grant else mem.email),
            "other_avatar_url": (their_grant["owner_avatar_url"] if their_grant else recipient_avatar_url),
            "blood_group": their_grant["blood_group"] if their_grant else "",
            "latest_health_score": their_grant["latest_health_score"] if their_grant else None,
            "health_status": their_grant["health_status"] if their_grant else None,
            "urgent_alert_count": their_grant["urgent_alert_count"] if their_grant else 0,
            "next_appointment_at": their_grant["next_appointment_at"] if their_grant else None,
            "next_appointment_title": their_grant["next_appointment_title"] if their_grant else None,
            "due_vaccine_count": their_grant["due_vaccine_count"] if their_grant else 0,
            "wearable_avg_steps": their_grant["wearable_avg_steps"] if their_grant else None,
            "last_updated": their_grant["last_updated"] if their_grant else mem.updated_at,
            "my_grant_to_them": my_grant,
            "their_grant_to_me": their_grant,
        }

    for owner_id, their_grant in incoming_by_owner_id.items():
        if owner_id in seen_incoming_owner_ids:
            continue
        key = f"user:{owner_id}"
        connections[key] = {
            "connection_key": key,
            "direction": "incoming",
            "other_name": their_grant["owner_name"],
            "other_email": their_grant["owner_email"],
            "other_avatar_url": their_grant["owner_avatar_url"],
            "blood_group": their_grant["blood_group"],
            "latest_health_score": their_grant["latest_health_score"],
            "health_status": their_grant["health_status"],
            "urgent_alert_count": their_grant["urgent_alert_count"],
            "next_appointment_at": their_grant["next_appointment_at"],
            "next_appointment_title": their_grant["next_appointment_title"],
            "due_vaccine_count": their_grant["due_vaccine_count"],
            "wearable_avg_steps": their_grant["wearable_avg_steps"],
            "last_updated": their_grant["last_updated"],
            "my_grant_to_them": None,
            "their_grant_to_me": their_grant,
        }

    def _sort_key(c: dict) -> tuple:
        dir_rank = {"mutual": 0, "incoming": 1, "outgoing": 2}[c["direction"]]
        out_status = (c["my_grant_to_them"] or {}).get("status", "")
        status_rank = 0 if out_status == "active" else 1 if out_status == "invited" else 2
        return (dir_rank, status_rank, (c["other_name"] or "").lower())

    return sorted(connections.values(), key=_sort_key)


def build_shared_overview(membership: FamilyMembership, viewer, request=None) -> dict:
    if membership.user_id != viewer.id or membership.status != FamilyMembership.Status.ACTIVE:
        raise PermissionError("You do not have active access to this shared profile.")
    if not membership.circle.is_active:
        raise PermissionError("This care circle is no longer active.")

    owner = membership.circle.owner
    allowed = _allowed_permissions_for(membership)

    _audit(
        viewer,
        membership.circle,
        membership,
        "viewed_shared_profile",
        f"{_display_name_for_user(viewer)} viewed {_display_name_for_user(owner)}'s shared health overview.",
        metadata={"permissions_accessed": sorted(allowed)},
    )

    profile = getattr(owner, "health_profile", None)
    data: dict = {
        "membership_id": membership.id,
        "circle_name": membership.circle.name,
        "owner_name": _display_name_for_user(owner),
        "owner_avatar_url": _avatar_url_for_user(owner, request=request),
        "role": membership.role,
        "allowed_permissions": sorted(allowed),
        "viewed_at": timezone.now().isoformat(),
        "profile": None,
        "reports": None,
        "trends": None,
        "medications": None,
        "symptoms": None,
        "journal": None,
        "care_schedule": None,
        "wearables": None,
        "weekly_progress": None,
        "doctor_summary": None,
        "emergency_profile": None,
    }

    if PermissionGrant.Permission.PROFILE in allowed:
        data["profile"] = {
            "identity": _profile_identity(profile, owner),
            "known_conditions": _profile_relation(profile, "known_conditions", ["name", "status", "diagnosed_year"]),
            "allergies": _profile_relation(profile, "allergies", ["name", "reaction", "severity"]),
            "emergency_contacts": _profile_relation(
                profile,
                "emergency_contacts",
                ["name", "relation", "phone", "email", "is_primary"],
            ),
        }

    if PermissionGrant.Permission.REPORTS in allowed:
        active_reports, archived_reports = _categorize_reports(owner, include_full_details=True)
        data["reports"] = {
            "active": active_reports,
            "archived": archived_reports,
        }
        # Surface top abnormal biomarkers for the 5-second Overview tab
        abnormal_markers: list[dict] = []
        for report in active_reports:
            for bm in report.get("biomarkers") or []:
                if bm.get("status") in {"low", "high", "critical"}:
                    abnormal_markers.append(
                        {
                            **bm,
                            "report_title": report["document_title"],
                            "source_date": report.get("source_date"),
                        }
                    )
        abnormal_markers.sort(
            key=lambda m: (
                {"critical": 0, "high": 1, "low": 2}.get(m.get("status", ""), 3),
                -(m.get("severity") or 0),
            )
        )
        data["top_abnormal_biomarkers"] = abnormal_markers[:6]
    else:
        data["top_abnormal_biomarkers"] = []

    if PermissionGrant.Permission.TRENDS in allowed:
        data["trends"] = [
            {
                "biomarker": trend.biomarker_name,
                "label": trend.label,
                "first_value": trend.first_value,
                "latest_value": trend.latest_value,
                "delta": trend.delta,
                "unit": trend.unit,
                "graph_points": trend.graph_points[:10],
                "risk_awareness": trend.risk_awareness[:3],
                "doctor_prompts": trend.doctor_prompts[:3],
            }
            for trend in TrendInsight.objects.filter(owner=owner).order_by("label", "biomarker_name")[:12]
        ]

    if PermissionGrant.Permission.MEDICATIONS in allowed:
        active_meds, past_meds, rx_flags = _categorize_medications(owner, include_full_details=True)
        warnings = list(
            MedicationWarning.objects.filter(
                analysis__owner=owner,
                severity__in=[
                    MedicationWarning.Severity.HIGH,
                    MedicationWarning.Severity.CRITICAL,
                    MedicationWarning.Severity.MODERATE,
                ],
            )
            .select_related("medication", "analysis")
            .order_by("-created_at")[:10]
        )
        warnings.sort(
            key=lambda w: {"critical": 0, "high": 1, "moderate": 2}.get(w.severity, 3)
        )
        data["medications"] = {
            "active": active_meds,
            "past": past_meds,
            "mismatch_flags": rx_flags,
            "warnings": [
                {
                    "title": w.title,
                    "severity": w.severity,
                    "warning_type": w.warning_type,
                    "medicine": w.medication.brand_name if w.medication else None,
                    "message": w.message,
                    "action_prompt": w.action_prompt,
                    "is_expired_rx": w.analysis.is_expired,
                }
                for w in warnings
            ],
        }

    if PermissionGrant.Permission.SYMPTOMS in allowed:
        data["symptoms"] = [
            {
                "id": s.id,
                "symptom": s.symptom,
                "severity": s.severity,
                "pain_level": s.pain_level,
                "started_at": s.started_at.isoformat(),
                "ended_at": s.ended_at.isoformat() if s.ended_at else None,
                "doctor_consultation_recommended": s.doctor_consultation_recommended,
                "notes": s.notes[:200],
            }
            for s in SymptomLog.objects.filter(owner=owner).order_by("-started_at")[:10]
        ]

    if PermissionGrant.Permission.JOURNAL in allowed:
        data["journal"] = [
            {
                "entry_date": entry.entry_date.isoformat(),
                "title": entry.title,
                "mood": entry.mood,
                "stress": entry.stress,
                "sleep_hours": str(entry.sleep_hours) if entry.sleep_hours is not None else None,
                "water_ml": entry.water_ml,
                "systolic_bp": entry.systolic_bp,
                "diastolic_bp": entry.diastolic_bp,
                "blood_sugar_mg_dl": entry.blood_sugar_mg_dl,
                "notes": entry.notes[:180],
            }
            for entry in JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:8]
        ]

    if PermissionGrant.Permission.SYMPTOMS in allowed or PermissionGrant.Permission.JOURNAL in allowed:
        data["weekly_progress"] = compute_weekly_progress(owner)

    if PermissionGrant.Permission.JOURNAL in allowed or PermissionGrant.Permission.REPORTS in allowed:
        latest_plans = []
        for plan_type in [LifestylePlan.PlanType.DIET, LifestylePlan.PlanType.EXERCISE]:
            plan = (
                LifestylePlan.objects.filter(owner=owner, plan_type=plan_type)
                .order_by("-generated_at")
                .first()
            )
            if plan:
                latest_plans.append(
                    {
                        "id": plan.id,
                        "plan_type": plan.plan_type,
                        "title": plan.title,
                        "summary": plan.summary,
                        "recommendations": plan.recommendations[:6],
                        "restrictions": plan.restrictions[:4],
                        "doctor_consultation_prompts": plan.doctor_consultation_prompts[:3],
                        "generated_at": plan.generated_at.isoformat(),
                    }
                )
        data["lifestyle_plans"] = latest_plans
    else:
        data["lifestyle_plans"] = None

    if PermissionGrant.Permission.DOCTOR_SUMMARY in allowed:
        latest_summary = DoctorSummary.objects.filter(owner=owner).order_by("-generated_at").first()
        if latest_summary:
            data["doctor_summary"] = {
                "id": latest_summary.id,
                "title": latest_summary.title,
                "generated_at": latest_summary.generated_at.isoformat(),
                "narrative": (latest_summary.summary_payload or {}).get("narrative"),
                "questions_for_doctor": latest_summary.questions_for_doctor,
            }

    if PermissionGrant.Permission.CARE_SCHEDULE in allowed:
        data["care_schedule"] = _collect_care_schedule(owner)

    if PermissionGrant.Permission.WEARABLES in allowed:
        data["wearables"] = _collect_wearable_summary(owner)

    if PermissionGrant.Permission.EMERGENCY_PROFILE in allowed:
        data["emergency_profile"] = build_emergency_profile(owner)

    data["care_brief"] = _build_shared_care_brief(data, allowed)
    return data


def open_shared_document_preview(membership: FamilyMembership, viewer, document_id: int) -> MedicalDocument:
    """Strictly permission-checked preview of an owner's original lab report or prescription."""
    if membership.user_id != viewer.id or membership.status != FamilyMembership.Status.ACTIVE:
        raise PermissionError("You do not have active access to this shared profile.")
    if not membership.circle.is_active:
        raise PermissionError("This care circle is no longer active.")

    owner = membership.circle.owner
    allowed = _allowed_permissions_for(membership)

    document = MedicalDocument.objects.filter(
        id=document_id,
        owner=owner,
        is_deleted=False,
    ).first()
    if not document:
        raise FileNotFoundError("Document not found.")

    if document.document_type == MedicalDocument.DocumentType.LAB_REPORT:
        if PermissionGrant.Permission.REPORTS not in allowed:
            raise PermissionError("Lab reports are not currently shared with you.")
    elif document.document_type == MedicalDocument.DocumentType.PRESCRIPTION:
        if PermissionGrant.Permission.MEDICATIONS not in allowed:
            raise PermissionError("Prescriptions are not currently shared with you.")
    else:
        raise PermissionError("This document type cannot be previewed via Family Care sharing.")

    _audit(
        viewer,
        membership.circle,
        membership,
        "previewed_shared_document",
        f"{_display_name_for_user(viewer)} previewed '{document.title}'.",
        metadata={"document_id": document.id, "document_type": document.document_type},
    )
    return document


def build_shared_ai_context(membership: FamilyMembership, viewer) -> tuple[dict, list[str], list[str]]:
    """Build strictly permission-gated AI context plus explicit allowed and hidden lists."""
    overview = build_shared_overview(membership, viewer)
    allowed = overview["allowed_permissions"]
    hidden = [p for p in ALL_PERMISSIONS if p not in set(allowed)]

    active_today: dict = {}
    historical_archive: dict = {}
    shared_data: dict = {
        "loved_one_name": overview["owner_name"],
        "viewer_role": overview["role"],
    }

    if overview.get("profile"):
        shared_data["profile"] = overview["profile"]
    elif overview.get("emergency_profile"):
        shared_data["emergency_profile"] = overview["emergency_profile"]

    if overview.get("reports"):
        active_today["current_reports"] = overview["reports"]["active"]
        historical_archive["older_or_archived_reports"] = overview["reports"]["archived"]

    if overview.get("medications"):
        active_today["active_medicines"] = overview["medications"]["active"]
        historical_archive["past_stopped_or_expired_medicines"] = overview["medications"]["past"]
        shared_data["medication_warnings"] = overview["medications"]["warnings"]
        shared_data["mismatch_flags"] = overview["medications"]["mismatch_flags"]

    if overview.get("trends"):
        shared_data["biomarker_trends"] = overview["trends"]

    if overview.get("symptoms") is not None:
        active_today["ongoing_symptoms"] = [s for s in overview["symptoms"] if not s.get("ended_at")]
        historical_archive["resolved_symptoms"] = [s for s in overview["symptoms"] if s.get("ended_at")]

    if overview.get("journal") is not None:
        shared_data["recent_journal"] = overview["journal"]

    if overview.get("weekly_progress"):
        active_today["weekly_progress"] = overview["weekly_progress"]

    if overview.get("lifestyle_plans"):
        shared_data["lifestyle_plans"] = overview["lifestyle_plans"]

    if overview.get("doctor_summary"):
        shared_data["latest_doctor_summary"] = overview["doctor_summary"]

    shared_data["active_today"] = active_today
    shared_data["historical_archive"] = historical_archive
    return shared_data, allowed, hidden


def ask_shared_health_assistant(
    membership: FamilyMembership,
    viewer,
    question: str,
    history: list[dict] | None = None,
) -> dict:
    """Answer a caregiver/family question about a loved one strictly within shared permissions."""
    if membership.user_id != viewer.id or membership.status != FamilyMembership.Status.ACTIVE:
        raise PermissionError("You do not have active access to this shared profile.")
    if not membership.circle.is_active:
        raise PermissionError("This care circle is no longer active.")

    owner = membership.circle.owner
    allowed = _allowed_permissions_for(membership)
    hidden = [p for p in ALL_PERMISSIONS if p not in allowed]

    # Log transparent audit WITHOUT storing raw question text
    _audit(
        viewer,
        membership.circle,
        membership,
        "asked_ai_about_shared_profile",
        f"{_display_name_for_user(viewer)} asked Care Circle AI about {_display_name_for_user(owner)}.",
        metadata={"permissions_accessed": sorted(allowed)},
    )

    shared_data, allowed_list, hidden_list = _assemble_shared_ai_payload(membership, owner, allowed)
    lowered = question.lower()
    safety_flags = sorted(term for term in FAMILY_AI_URGENT_TERMS if term in lowered)

    config = GEMINI_MODULES["health_assistant"]
    answer = _call_gemini_family_ai(config, shared_data, hidden_list, question, history or [], safety_flags)
    if not answer:
        answer = _family_ai_fallback_response(shared_data, hidden_list, safety_flags)

    return {
        "answer": answer,
        "safety_flags": safety_flags,
        "allowed_permissions": allowed_list,
        "hidden_permissions": hidden_list,
        "model_name": config.model,
        "prompt_version": FAMILY_ASSISTANT_PROMPT_VERSION,
        "sources_used": {
            "reports": len((shared_data.get("active_today") or {}).get("current_reports") or []),
            "active_medicines": len((shared_data.get("active_today") or {}).get("active_medicines") or []),
            "warnings": len(shared_data.get("medication_warnings") or []),
            "trends": len(shared_data.get("biomarker_trends") or []),
            "ongoing_symptoms": len((shared_data.get("active_today") or {}).get("ongoing_symptoms") or []),
        },
    }


def _assemble_shared_ai_payload(membership: FamilyMembership, owner, allowed: set[str]) -> tuple[dict, list[str], list[str]]:
    profile = getattr(owner, "health_profile", None)
    hidden = [p for p in ALL_PERMISSIONS if p not in allowed]
    active_today: dict = {}
    historical_archive: dict = {}
    shared_data: dict = {
        "loved_one_name": _display_name_for_user(owner),
        "viewer_role": membership.role,
    }

    if PermissionGrant.Permission.PROFILE in allowed:
        shared_data["profile"] = {
            "identity": _profile_identity(profile, owner),
            "known_conditions": _profile_relation(profile, "known_conditions", ["name", "status"]),
            "allergies": _profile_relation(profile, "allergies", ["name", "reaction", "severity"]),
        }
    elif PermissionGrant.Permission.EMERGENCY_PROFILE in allowed:
        shared_data["emergency_profile"] = build_emergency_profile(owner)

    if PermissionGrant.Permission.REPORTS in allowed:
        active_r, archived_r = _categorize_reports(owner, include_full_details=True)
        active_today["current_reports"] = active_r
        historical_archive["older_or_archived_reports"] = archived_r

    if PermissionGrant.Permission.MEDICATIONS in allowed:
        active_m, past_m, rx_flags = _categorize_medications(owner, include_full_details=True)
        warnings = list(
            MedicationWarning.objects.filter(
                analysis__owner=owner,
                severity__in=[
                    MedicationWarning.Severity.HIGH,
                    MedicationWarning.Severity.CRITICAL,
                    MedicationWarning.Severity.MODERATE,
                ],
            )
            .select_related("medication", "analysis")
            .order_by("-created_at")[:8]
        )
        active_today["active_medicines"] = active_m
        historical_archive["past_stopped_or_expired_medicines"] = past_m
        shared_data["medication_warnings"] = [
            {
                "title": w.title,
                "severity": w.severity,
                "medicine": w.medication.brand_name if w.medication else None,
                "message": w.message,
                "is_expired_rx": w.analysis.is_expired,
            }
            for w in warnings
        ]
        shared_data["mismatch_flags"] = rx_flags

    if PermissionGrant.Permission.TRENDS in allowed:
        shared_data["biomarker_trends"] = [
            {
                "biomarker": t.biomarker_name,
                "label": t.label,
                "first_value": t.first_value,
                "latest_value": t.latest_value,
                "delta": t.delta,
                "unit": t.unit,
            }
            for t in TrendInsight.objects.filter(owner=owner).order_by("label", "biomarker_name")[:12]
        ]

    if PermissionGrant.Permission.SYMPTOMS in allowed:
        symptoms = list(SymptomLog.objects.filter(owner=owner).order_by("-started_at")[:10])
        active_today["ongoing_symptoms"] = [
            {
                "symptom": s.symptom,
                "severity": s.severity,
                "pain_level": s.pain_level,
                "started_at": s.started_at.isoformat(),
                "doctor_consultation_recommended": s.doctor_consultation_recommended,
            }
            for s in symptoms
            if s.ended_at is None
        ]
        historical_archive["resolved_symptoms"] = [
            {"symptom": s.symptom, "ended_at": s.ended_at.isoformat()}
            for s in symptoms
            if s.ended_at is not None
        ]

    if PermissionGrant.Permission.JOURNAL in allowed:
        shared_data["recent_journal"] = [
            {
                "entry_date": e.entry_date.isoformat(),
                "title": e.title,
                "mood": e.mood,
                "stress": e.stress,
                "sleep_hours": str(e.sleep_hours) if e.sleep_hours is not None else None,
                "systolic_bp": e.systolic_bp,
                "diastolic_bp": e.diastolic_bp,
                "blood_sugar_mg_dl": e.blood_sugar_mg_dl,
                "notes": e.notes[:140],
            }
            for e in JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:6]
        ]

    if PermissionGrant.Permission.SYMPTOMS in allowed or PermissionGrant.Permission.JOURNAL in allowed:
        active_today["weekly_progress"] = compute_weekly_progress(owner)

    if PermissionGrant.Permission.CARE_SCHEDULE in allowed:
        shared_data["care_schedule"] = _collect_care_schedule(owner)

    if PermissionGrant.Permission.WEARABLES in allowed:
        shared_data["wearables"] = _collect_wearable_summary(owner)

    if PermissionGrant.Permission.DOCTOR_SUMMARY in allowed:
        ds = DoctorSummary.objects.filter(owner=owner).order_by("-generated_at").first()
        if ds:
            shared_data["latest_doctor_summary"] = {
                "title": ds.title,
                "narrative": (ds.summary_payload or {}).get("narrative"),
                "questions_for_doctor": ds.questions_for_doctor[:5],
            }

    shared_data["active_today"] = active_today
    shared_data["historical_archive"] = historical_archive
    return shared_data, sorted(allowed), hidden


def _call_gemini_family_ai(
    config,
    shared_data: dict,
    hidden_sections: list[str],
    question: str,
    history: list[dict],
    safety_flags: list[str],
) -> str:
    if not config.api_key:
        return ""

    history_lines = []
    for item in history[-6:]:
        role = str(item.get("role", "user")).upper()
        content = str(item.get("content", "")).strip()
        if content:
            history_lines.append(f"{role}: {content}")

    prompt = (
        f"SHARED_DATA (only permitted sections):\n{json.dumps(shared_data, default=str)}\n\n"
        f"HIDDEN_SECTIONS (do NOT reveal or invent anything for these): {', '.join(hidden_sections) or 'none'}\n\n"
        + (f"RECENT_CHAT:\n" + "\n".join(history_lines) + "\n\n" if history_lines else "")
        + f"CAREGIVER_QUESTION:\n{question}\n\n"
        + (
            f"SAFETY ALERT: Urgent keywords detected ({', '.join(safety_flags)}). "
            "Strongly advise contacting a qualified doctor or local emergency services immediately.\n"
            if safety_flags
            else ""
        )
        + "Answer warmly, clearly, and concisely strictly from SHARED_DATA."
    )
    try:
        client = genai.Client(api_key=config.api_key)
        res = client.models.generate_content(
            model=config.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=FAMILY_ASSISTANT_SYSTEM_INSTRUCTION,
                temperature=0.25,
            ),
        )
        return (getattr(res, "text", None) or "").strip()
    except Exception:
        logger.exception("Care Circle Gemini AI call failed; using contextual fallback.")
        return ""


def _family_ai_fallback_response(shared_data: dict, hidden_sections: list[str], safety_flags: list[str]) -> str:
    name = shared_data.get("loved_one_name", "Your loved one")
    parts: list[str] = []
    if safety_flags:
        parts.append(
            "If this is urgent or involves concerning symptoms, please contact a qualified doctor or emergency services right away."
        )
    active = shared_data.get("active_today") or {}
    reports = active.get("current_reports") or []
    meds = active.get("active_medicines") or []
    warnings = [w for w in (shared_data.get("medication_warnings") or []) if w.get("severity") in {"high", "critical"}]
    ongoing = active.get("ongoing_symptoms") or []

    if reports:
        latest = reports[0]
        score = latest.get("health_score")
        parts.append(
            f"{name}'s latest shared report is **{latest['document_title']}**"
            + (f" (score {score}/100)." if score is not None else ".")
        )
    if warnings:
        parts.append(f"**Important warning:** {warnings[0]['title']} — {warnings[0]['message']}")
    if meds:
        med_names = ", ".join(m["brand_name"] for m in meds[:5])
        parts.append(f"Active medicines: {med_names}.")
    if ongoing:
        parts.append(f"Ongoing symptoms: {', '.join(s['symptom'] for s in ongoing[:3])}.")
    if hidden_sections:
        pretty_hidden = ", ".join(h.replace("_", " ") for h in hidden_sections)
        parts.append(f"*(Not currently shared with you: {pretty_hidden}.)*")
    if not parts:
        return f"I can only see the limited sections {name} has shared with you. Ask {name} to enable more areas if you need fuller health context."
    return "\n\n".join(parts)


def build_family_dashboard(owner) -> dict:
    circles = FamilyCircle.objects.filter(owner=owner, is_active=True).prefetch_related(
        "memberships",
        "memberships__permission_grants",
        "invitations",
    )
    alerts = []
    for circle in circles:
        pending = circle.invitations.filter(
            status=FamilyInvitation.Status.PENDING,
            expires_at__gt=timezone.now(),
        ).count()
        if pending:
            alerts.append(
                {
                    "kind": "pending_invitation",
                    "title": f"{pending} pending invitation(s)",
                    "summary": f"{circle.name} has invitations waiting for acceptance.",
                }
            )
    return {
        "circles": [
            {
                "id": circle.id,
                "name": circle.name,
                "description": circle.description,
                "member_count": circle.memberships.count(),
                "active_member_count": circle.memberships.filter(status=FamilyMembership.Status.ACTIVE).count(),
            }
            for circle in circles
        ],
        "alerts": alerts,
        "incoming_invite_count": len(get_pending_invitations_for_user(owner)),
        "shared_with_me_count": len(list_shared_with_me(owner)),
        "recent_audit": [
            {
                "action": event.action,
                "summary": event.summary,
                "created_at": event.created_at,
            }
            for event in FamilyAccessAudit.objects.filter(circle__owner=owner).order_by("-created_at")[:12]
        ],
    }


def generate_doctor_summary(owner) -> DoctorSummary:
    payload = build_doctor_summary_payload(owner)
    config = GEMINI_MODULES["doctor_summary"]

    narrative = _call_gemini_doctor_summary(config, payload)
    if narrative is None:
        narrative = _contextual_fallback_narrative(payload)

    payload["narrative"] = {
        "executive_brief": narrative.executive_brief.strip(),
        "priority_findings": [f.strip() for f in narrative.priority_findings if f.strip()],
        "active_medication_review": narrative.active_medication_review.strip(),
        "daily_progress_note": narrative.daily_progress_note.strip(),
    }
    questions = [q.strip() for q in narrative.questions_for_doctor if q.strip()]

    return DoctorSummary.objects.create(
        owner=owner,
        title="Doctor-ready health summary",
        summary_payload=payload,
        questions_for_doctor=questions,
        model_name=config.model,
        prompt_version=PROMPT_VERSION,
    )


def build_doctor_summary_payload(owner) -> dict:
    profile = getattr(owner, "health_profile", None)
    active_reports, archived_reports = _categorize_reports(owner)
    active_meds, past_meds, rx_flags = _categorize_medications(owner)
    weekly_progress = compute_weekly_progress(owner)

    mismatch_flags = list(rx_flags)
    for flag in weekly_progress.get("mismatch_flags", []):
        if flag not in mismatch_flags:
            mismatch_flags.append(flag)

    warnings = list(
        MedicationWarning.objects.filter(analysis__owner=owner)
        .select_related("medication", "analysis")
        .order_by("-created_at")[:8]
    )

    all_meds = active_meds + past_meds
    all_reports = active_reports + archived_reports

    return {
        "patient_identity": _profile_identity(profile, owner),
        "known_conditions": _profile_relation(profile, "known_conditions", ["name", "status", "diagnosed_year"]),
        "allergies": _profile_relation(profile, "allergies", ["name", "reaction", "severity"]),
        # Preserved legacy keys for compatibility
        "current_medicines": [
            {
                "brand_name": m["brand_name"],
                "active_ingredient": m["active_ingredient"],
                "strength": m["strength"],
                "purpose": m["purpose"],
                "status": m["user_status"],
            }
            for m in all_meds[:12]
        ],
        "recent_reports": [
            {
                "document_title": r["document_title"],
                "source_date": r["source_date"],
                "health_score": r["health_score"],
                "health_status": r["health_status"],
                "key_findings": r["key_findings"][:3],
                "user_status": r["user_status"],
            }
            for r in all_reports[:5]
        ],
        "important_biomarker_trends": [
            {
                "biomarker": trend.biomarker_name,
                "label": trend.label,
                "latest_value": trend.latest_value,
                "unit": trend.unit,
            }
            for trend in TrendInsight.objects.filter(owner=owner).order_by("label", "biomarker_name")[:8]
        ],
        "risk_factors": _risk_factors(owner, profile),
        "symptoms": [
            {
                "symptom": symptom.symptom,
                "severity": symptom.severity,
                "pain_level": symptom.pain_level,
                "started_at": symptom.started_at.isoformat(),
                "ended_at": symptom.ended_at.isoformat() if symptom.ended_at else None,
                "doctor_consultation_recommended": symptom.doctor_consultation_recommended,
            }
            for symptom in SymptomLog.objects.filter(owner=owner).order_by("-started_at")[:8]
        ],
        "journal_patterns": [
            {
                "entry_date": entry.entry_date.isoformat(),
                "mood": entry.mood,
                "stress": entry.stress,
                "sleep_hours": str(entry.sleep_hours) if entry.sleep_hours is not None else None,
                "notes": entry.notes[:180],
            }
            for entry in JournalEntry.objects.filter(owner=owner).order_by("-entry_date", "-created_at")[:8]
        ],
        # Enriched lifecycle-aware clinical brief keys
        "active_medicines": active_meds,
        "past_medicines": past_meds,
        "active_reports": active_reports,
        "archived_reports": archived_reports,
        "medication_warnings": [
            {
                "title": w.title,
                "severity": w.severity,
                "medicine": w.medication.brand_name if w.medication else None,
                "message": w.message,
                "is_expired_rx": w.analysis.is_expired,
            }
            for w in warnings
        ],
        "weekly_progress": weekly_progress,
        "mismatch_flags": mismatch_flags,
        "upcoming_appointments": _collect_care_schedule(owner)["appointments"][:5],
        "vaccination_highlights": _collect_care_schedule(owner)["vaccinations"][:6],
        "wearable_7d_averages": _collect_wearable_summary(owner).get("weekly_averages") or {},
    }


def _call_gemini_doctor_summary(config, payload: dict) -> DoctorSummaryNarrativeSchema | None:
    if not config.api_key:
        return None
    prompt = (
        "Create a concise, accurate, doctor-ready pre-visit summary from the patient's records below. "
        "Explicitly distinguish active medicines/reports from historical ones and highlight any allergies, "
        "critical/high warnings, or mismatch flags.\n\n"
        f"PATIENT DATA:\n{json.dumps(payload, default=str)}"
    )
    try:
        client = genai.Client(api_key=config.api_key)
        response = client.models.generate_content(
            model=config.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=DoctorSummaryNarrativeSchema,
                temperature=0.2,
                system_instruction=DOCTOR_SUMMARY_SYSTEM_INSTRUCTION,
            ),
        )
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, DoctorSummaryNarrativeSchema):
            return parsed
        if isinstance(parsed, BaseModel):
            return DoctorSummaryNarrativeSchema.model_validate(parsed.model_dump())
        if isinstance(parsed, dict):
            return DoctorSummaryNarrativeSchema.model_validate(parsed)
        raw_text = (getattr(response, "text", None) or "").strip()
        if raw_text:
            return DoctorSummaryNarrativeSchema.model_validate_json(raw_text)
    except Exception:
        logger.exception("Gemini doctor summary generation failed; falling back to contextual brief.")
    return None


def _contextual_fallback_narrative(payload: dict) -> DoctorSummaryNarrativeSchema:
    identity = payload.get("patient_identity") or {}
    conditions = [c["name"] for c in payload.get("known_conditions") or [] if c.get("name")]
    allergies = payload.get("allergies") or []
    active_reports = payload.get("active_reports") or []
    active_meds = payload.get("active_medicines") or []
    past_meds = payload.get("past_medicines") or []
    warnings = payload.get("medication_warnings") or []
    weekly = payload.get("weekly_progress") or {}
    mismatch_flags = payload.get("mismatch_flags") or []
    ongoing_symptoms = [s for s in payload.get("symptoms") or [] if not s.get("ended_at")]

    cond_text = f"managing {', '.join(conditions)}" if conditions else "tracking general health"
    age_text = f"{identity['age']}-year-old " if identity.get("age") else ""
    executive_brief = (
        f"Summary prepared for {age_text}patient ({identity.get('username', 'Patient')}) {cond_text}. "
        f"Includes {len(active_reports)} active lab report(s), {len(active_meds)} active medicine(s), "
        f"and {len(ongoing_symptoms)} ongoing symptom(s)."
    )

    findings: list[str] = []
    if allergies:
        formatted = ", ".join(
            f"{a['name']} ({a.get('severity') or 'recorded'})" for a in allergies
        )
        findings.append(f"Allergies on record: {formatted}.")
    for r in active_reports[:2]:
        score_text = f"score {r['health_score']}/100" if r.get("health_score") is not None else r.get("health_status", "")
        findings.append(f"Recent report '{r['document_title']}': {score_text}.")
        for finding in (r.get("key_findings") or [])[:1]:
            findings.append(finding)
    for w in warnings[:2]:
        if w.get("severity") in {"high", "critical"}:
            findings.append(f"Medication alert ({w['severity']}): {w['title']}.")
    if mismatch_flags:
        findings.append(f"Lifecycle/progress note: {', '.join(mismatch_flags[:3])}.")
    if not findings:
        findings.append("No urgent findings recorded across current reports or active warnings.")

    active_names = ", ".join(m["brand_name"] for m in active_meds[:6]) or "none currently active"
    past_names = ", ".join(m["brand_name"] for m in past_meds[:4])
    med_review = f"Currently active medicines: {active_names}."
    if past_names:
        med_review += f" Past, stopped, or expired (not currently active): {past_names}."

    improved = [i["metric"] for i in weekly.get("improved") or []]
    dropped = [i["metric"] for i in weekly.get("needs_attention") or []]
    daily_parts = []
    if improved:
        daily_parts.append(f"Improved this week: {', '.join(improved)}")
    if dropped:
        daily_parts.append(f"Needs attention this week: {', '.join(dropped)}")
    if ongoing_symptoms:
        daily_parts.append(
            f"Ongoing symptoms: {', '.join(s['symptom'] for s in ongoing_symptoms[:3])}"
        )
    daily_note = ". ".join(daily_parts) + "." if daily_parts else "No significant weekly daily-health shifts logged yet."

    questions = []
    if active_reports:
        questions.append(
            f"Which markers in my latest report ({active_reports[0]['document_title']}) should we prioritize first?"
        )
    if active_meds or past_meds:
        questions.append("Should my current medications, doses, or refills be adjusted based on recent progress?")
    if allergies:
        questions.append(
            f"Are all my active treatments safe given my recorded allergy to {allergies[0]['name']}?"
        )
    if ongoing_symptoms:
        questions.append(
            f"Could my ongoing {ongoing_symptoms[0]['symptom']} be related to my current conditions or medications?"
        )
    if len(questions) < 3:
        questions.append("What specific lifestyle habit or follow-up test would help most before my next visit?")

    return DoctorSummaryNarrativeSchema(
        executive_brief=executive_brief,
        priority_findings=findings[:5],
        active_medication_review=med_review,
        daily_progress_note=daily_note,
        questions_for_doctor=questions[:5],
    )


def build_emergency_preview(owner) -> dict:
    return build_emergency_profile(owner)


def create_emergency_share(
    owner,
    expires_in_hours: int = 72,
    label: str = "Emergency profile",
    keep_synced: bool = True,
) -> EmergencyProfileShare:
    expires_at = timezone.now() + timedelta(hours=expires_in_hours)
    payload = build_emergency_profile(owner)
    share = EmergencyProfileShare.objects.create(
        owner=owner,
        label=label.strip()[:180] or "Emergency profile",
        expires_at=expires_at,
        profile_payload=payload,
        keep_synced=keep_synced,
        last_refreshed_at=timezone.now(),
    )
    share.qr_payload = {
        "type": "medclaro_emergency_profile",
        "token": share.token,
        "expires_at": expires_at.isoformat(),
        "public_path": f"/emergency/{share.token}",
        "access_path": f"/api/v1/family-care/emergency-shares/{share.token}/public/",
    }
    share.save(update_fields=["qr_payload"])
    return share


def refresh_emergency_share(share: EmergencyProfileShare) -> EmergencyProfileShare:
    share.profile_payload = build_emergency_profile(share.owner)
    share.last_refreshed_at = timezone.now()
    share.save(update_fields=["profile_payload", "last_refreshed_at"])
    return share


def build_emergency_profile(owner) -> dict:
    profile = getattr(owner, "health_profile", None)
    active_meds, _, _ = _categorize_medications(owner)
    insurance_items: list[dict] = []
    doctor_contacts: list[dict] = []
    try:
        from future_modules.models import Appointment, InsurancePolicy

        insurance_items = [
            {
                "provider_name": p.provider_name,
                "policy_number": p.policy_number,
                "coverage_type": p.coverage_type,
                "emergency_claim_phone": p.emergency_claim_phone,
                "valid_until": p.valid_until.isoformat() if p.valid_until else None,
            }
            for p in InsurancePolicy.objects.filter(owner=owner, share_in_emergency=True)[:5]
        ]
        seen_doctors: set[tuple[str, str]] = set()
        for appt in Appointment.objects.filter(owner=owner, share_in_emergency=True).order_by("-appointment_at")[:10]:
            name = (appt.doctor_name or appt.clinic or appt.title).strip()
            phone = (appt.doctor_phone or "").strip()
            key = (name.lower(), phone.lower())
            if not name or key in seen_doctors:
                continue
            seen_doctors.add(key)
            doctor_contacts.append(
                {
                    "doctor_name": name,
                    "specialty": appt.specialty,
                    "clinic": appt.clinic,
                    "phone": phone,
                }
            )
            if len(doctor_contacts) >= 5:
                break
    except Exception:
        pass

    return {
        "patient_name": _display_name_for_user(owner),
        "age": profile.age if profile else None,
        "gender": profile.gender if profile else "",
        "blood_group": profile.blood_group if profile else "",
        "allergies": _profile_relation(profile, "allergies", ["name", "reaction", "severity"]),
        "current_medicines": [
            {
                "brand_name": m["brand_name"],
                "active_ingredient": m["active_ingredient"],
                "strength": m["strength"],
            }
            for m in active_meds[:12]
        ],
        "known_diseases": _profile_relation(profile, "known_conditions", ["name", "status"]),
        "emergency_contacts": _profile_relation(
            profile,
            "emergency_contacts",
            ["name", "relation", "phone", "email", "is_primary"],
        ),
        "insurance": insurance_items,
        "doctor_contacts": doctor_contacts,
        "safety_notes": [
            "Emergency profile is limited to critical information.",
            "Only insurance policies and doctor contacts you explicitly opted in are shown.",
            "Access tokens expire and can be revoked by the owner.",
        ],
    }


def access_emergency_share(share: EmergencyProfileShare) -> dict:
    now = timezone.now()
    update_fields = ["last_accessed_at", "access_count"]
    if share.keep_synced:
        payload = build_emergency_profile(share.owner)
        share.profile_payload = payload
        share.last_refreshed_at = now
        update_fields.extend(["profile_payload", "last_refreshed_at"])
    else:
        payload = dict(share.profile_payload or {})
    share.last_accessed_at = now
    share.access_count = (share.access_count or 0) + 1
    share.save(update_fields=update_fields)

    payload.setdefault("label", share.label)
    payload["keep_synced"] = share.keep_synced
    payload["expires_at"] = share.expires_at.isoformat()
    payload["last_accessed_at"] = share.last_accessed_at.isoformat()
    return payload


def _categorize_reports(owner, include_full_details: bool = False) -> tuple[list[dict], list[dict]]:
    qs = ReportAnalysis.objects.filter(
        owner=owner,
        status=ReportAnalysis.ProcessingStatus.COMPLETED,
    ).select_related("document")
    if include_full_details:
        qs = qs.prefetch_related("biomarkers")
    reports = list(qs.order_by("-document__source_date", "-created_at")[:8])
    active: list[dict] = []
    archived: list[dict] = []
    for report in reports:
        lifecycle = (report.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = lifecycle.get("status")
        freshness = compute_report_freshness(report)
        item = {
            "id": report.id,
            "document_id": report.document_id,
            "document_title": report.document.title,
            "original_filename": report.document.original_filename,
            "content_type": report.document.content_type,
            "source_date": report.document.source_date.isoformat() if report.document.source_date else None,
            "health_score": report.health_score,
            "health_status": report.health_status,
            "key_findings": report.key_findings[:5],
            "overall_summary": (report.analysis_payload or {}).get("overall_summary", ""),
            "system_freshness": freshness,
            "user_status": user_status or freshness,
        }
        if include_full_details:
            item["food_guidance"] = report.food_guidance[:6]
            item["lifestyle_guidance"] = report.lifestyle_guidance[:6]
            item["doctor_prompts"] = report.doctor_prompts[:5]
            item["disclaimer"] = report.disclaimer
            item["biomarkers"] = [
                {
                    "name": bm.name,
                    "value": bm.value,
                    "unit": bm.unit,
                    "normal_range": bm.normal_range,
                    "status": bm.status,
                    "severity": bm.severity,
                    "summary": bm.summary,
                }
                for bm in report.biomarkers.all()
            ]
        if user_status in {"superseded", "archived"} or freshness == "historical":
            archived.append(item)
        else:
            active.append(item)
    return active, archived


def _categorize_medications(owner, include_full_details: bool = False) -> tuple[list[dict], list[dict], list[str]]:
    meds = list(
        Medication.objects.filter(owner=owner)
        .select_related("analysis", "analysis__document")
        .prefetch_related("schedules")
        .order_by("-analysis__prescription_date", "-created_at")[:20]
    )
    active: list[dict] = []
    past: list[dict] = []
    mismatch_flags: list[str] = []

    for medication in meds:
        schedule = medication.schedules.first()
        plan = (schedule.notification_plan or {}) if schedule else {}
        rx_lifecycle = (medication.analysis.analysis_payload or {}).get("user_lifecycle") or {}
        user_status = (
            plan.get("user_status")
            or rx_lifecycle.get("status")
            or (schedule.reminder_status if schedule else "planned")
        )
        user_reason = plan.get("user_reason") or rx_lifecycle.get("reason") or ""
        is_exp = medication.analysis.is_expired

        med_obj = {
            "id": medication.id,
            "document_id": medication.analysis.document_id,
            "original_filename": medication.analysis.document.original_filename,
            "content_type": medication.analysis.document.content_type,
            "brand_name": medication.brand_name,
            "active_ingredient": medication.active_ingredient,
            "strength": medication.strength,
            "purpose": medication.purpose,
            "prescription_title": medication.analysis.document.title,
            "prescription_date": (
                medication.analysis.prescription_date.isoformat()
                if medication.analysis.prescription_date
                else None
            ),
            "is_expired": is_exp,
            "user_status": user_status,
            "user_reason": user_reason,
            "dosage": schedule.dosage if schedule else "",
            "frequency": schedule.frequency if schedule else "",
            "timing": schedule.timing if schedule else "",
        }
        if include_full_details:
            med_obj["usage_guidance"] = medication.usage_guidance
            med_obj["side_effects"] = medication.side_effects[:6]
            med_obj["food_warnings"] = medication.food_warnings[:4]
            med_obj["alcohol_warning"] = medication.alcohol_warning
            med_obj["driving_warning"] = medication.driving_warning
            med_obj["pregnancy_breastfeeding_note"] = medication.pregnancy_breastfeeding_note
        if user_status in {"completed", "stopped", "paused"}:
            past.append(med_obj)
            if user_status == "stopped" and "side effect" in user_reason.lower():
                mismatch_flags.append(f"stopped_for_side_effect:{medication.brand_name}")
        elif is_exp and user_status in {"active", "ongoing_renewed"}:
            active.append(med_obj)
            mismatch_flags.append(f"taking_expired_rx:{medication.brand_name}")
        elif is_exp:
            past.append(med_obj)
        else:
            active.append(med_obj)

    return active, past, mismatch_flags


def _display_name_for_user(user) -> str:
    full_name = ""
    if hasattr(user, "get_full_name"):
        full_name = user.get_full_name().strip()
    return full_name or user.get_username()


def _grant_defaults(membership: FamilyMembership, actor) -> None:
    _grant_permissions(membership, actor, ROLE_DEFAULT_PERMISSIONS.get(membership.role, []))


def _grant_permissions(membership: FamilyMembership, actor, permissions: list[str]) -> None:
    seen: set[str] = set()
    for permission in permissions:
        if permission in ALL_PERMISSIONS and permission not in seen:
            seen.add(permission)
            PermissionGrant.objects.create(
                membership=membership,
                permission=permission,
                granted_by=actor,
            )


def _build_shared_care_brief(data: dict, allowed: set[str]) -> dict:
    """Build a concise, strictly permission-scoped 'How are they doing?' summary."""
    highlights: list[str] = []
    needs_attention = False

    if data.get("medications"):
        warnings = data["medications"].get("warnings") or []
        crit_warnings = [w for w in warnings if w.get("severity") in {"high", "critical"}]
        if crit_warnings:
            needs_attention = True
            highlights.append(f"{len(crit_warnings)} important medication alert(s) to check.")
        flags = data["medications"].get("mismatch_flags") or []
        if flags:
            needs_attention = True
            highlights.append(f"{len(flags)} prescription status mismatch note(s).")
        active_count = len(data["medications"].get("active") or [])
        if active_count:
            highlights.append(f"{active_count} active medicine(s) on record.")

    if data.get("symptoms"):
        ongoing = [s for s in data["symptoms"] if not s.get("ended_at")]
        flagged = [s for s in ongoing if s.get("doctor_consultation_recommended")]
        if flagged:
            needs_attention = True
            highlights.append(
                f"{len(flagged)} ongoing symptom(s) marked for doctor review ({flagged[0]['symptom']})."
            )
        elif ongoing:
            highlights.append(f"{len(ongoing)} ongoing symptom(s) logged.")

    if data.get("reports"):
        active_reports = data["reports"].get("active") or []
        if active_reports:
            latest = active_reports[0]
            score = latest.get("health_score")
            status = latest.get("health_status") or ""
            if status in {"needs_attention", "critical"}:
                needs_attention = True
            score_label = f"{score}/100" if score is not None else status.replace("_", " ")
            highlights.append(f"Latest report '{latest['document_title']}': {score_label}.")

    if data.get("weekly_progress"):
        wp = data["weekly_progress"]
        if wp.get("mismatch_messages"):
            needs_attention = True
            highlights.append(wp["mismatch_messages"][0])
        elif wp.get("improved"):
            names = ", ".join(i["metric"] for i in wp["improved"][:2])
            highlights.append(f"Improved this week: {names}.")

    if data.get("care_schedule"):
        cs = data["care_schedule"]
        if cs.get("overdue_count", 0) > 0:
            needs_attention = True
            highlights.append(f"{cs['overdue_count']} overdue vaccine(s) to schedule.")
        if cs.get("appointments"):
            next_visit = cs["appointments"][0]
            highlights.append(f"Next visit: {next_visit['title']}.")

    if data.get("wearables"):
        avgs = (data["wearables"].get("weekly_averages") or {})
        parts = []
        if avgs.get("avg_steps") is not None:
            parts.append(f"{avgs['avg_steps']:,} avg steps")
        if avgs.get("avg_sleep_hours") is not None:
            parts.append(f"{avgs['avg_sleep_hours']}h avg sleep")
        if parts:
            highlights.append(f"7-day activity: {', '.join(parts)}.")

    if not highlights:
        if PermissionGrant.Permission.EMERGENCY_PROFILE in allowed and len(allowed) == 1:
            return {
                "status": "limited",
                "headline": "Emergency-only access active",
                "summary": "You can view critical allergies, blood group, active medicines, and emergency contacts.",
                "highlights": [],
            }
        return {
            "status": "steady",
            "headline": "No urgent alerts right now",
            "summary": "Everything currently visible to you looks steady with no urgent flags.",
            "highlights": [],
        }

    owner_name = data.get("owner_name", "Your loved one")
    if needs_attention:
        return {
            "status": "attention",
            "headline": f"{owner_name} has item(s) worth checking in on",
            "summary": "A few active signals are flagged for follow-up. Review the highlights below.",
            "highlights": highlights[:4],
        }
    return {
        "status": "steady",
        "headline": f"{owner_name} looks steady based on shared records",
        "summary": "No urgent medication alerts or flagged symptoms are visible right now.",
        "highlights": highlights[:4],
    }


def _audit(actor, circle, membership, action: str, summary: str, metadata: dict | None = None) -> None:
    FamilyAccessAudit.objects.create(
        actor=actor,
        circle=circle,
        membership=membership,
        action=action,
        summary=summary,
        metadata=metadata or {},
    )


def _profile_identity(profile: HealthProfile | None, owner) -> dict:
    return {
        "username": owner.get_username(),
        "email": getattr(owner, "email", ""),
        "age": profile.age if profile else None,
        "gender": profile.gender if profile else "",
        "blood_group": profile.blood_group if profile else "",
        "location": profile.location if profile else "",
    }


def _profile_relation(profile, relation: str, fields: list[str]) -> list[dict]:
    if not profile:
        return []
    return [
        {field: getattr(item, field) for field in fields}
        for item in getattr(profile, relation).all()
    ]


def _risk_factors(owner, profile) -> list[str]:
    factors = []
    if profile and profile.smoking == HealthProfile.Frequency.REGULAR:
        factors.append("Regular smoking recorded in profile.")
    if MedicationWarning.objects.filter(
        analysis__owner=owner,
        severity__in=[
            MedicationWarning.Severity.HIGH,
            MedicationWarning.Severity.CRITICAL,
        ],
    ).exists():
        factors.append("High-risk medication warning exists.")
    if SymptomLog.objects.filter(
        owner=owner,
        ended_at__isnull=True,
        doctor_consultation_recommended=True,
    ).exists():
        factors.append("Ongoing symptom log recommended doctor consultation.")
    return factors


def _avatar_url_for_user(user, request=None) -> str | None:
    if not user:
        return None
    account = getattr(user, "account", None)
    if not account or not getattr(account, "has_avatar", False):
        return None
    path = f"/api/v1/accounts/avatars/{account.avatar_id}/"
    return request.build_absolute_uri(path) if request else path


def _collect_care_schedule(owner) -> dict:
    try:
        from future_modules.models import Appointment, VaccinationRecord

        today = timezone.localdate()
        now = timezone.now()
        upcoming_appts = list(
            Appointment.objects.filter(
                owner=owner,
                status=Appointment.Status.UPCOMING,
                appointment_at__gte=now - timedelta(hours=1),
                appointment_at__lte=now + timedelta(days=60),
            ).order_by("appointment_at")[:6]
        )
        vaccines = list(
            VaccinationRecord.objects.filter(owner=owner)
            .exclude(status=VaccinationRecord.Status.SKIPPED)
            .order_by("next_due_on", "-administered_on")[:10]
        )
        due_or_overdue = 0
        overdue_count = 0
        vaccine_rows = []
        for v in vaccines:
            is_overdue = bool(
                v.status != VaccinationRecord.Status.COMPLETED
                and v.next_due_on
                and v.next_due_on < today
            )
            is_due_soon = bool(
                v.status != VaccinationRecord.Status.COMPLETED
                and v.next_due_on
                and today <= v.next_due_on <= today + timedelta(days=30)
            )
            if is_overdue:
                overdue_count += 1
                due_or_overdue += 1
            elif is_due_soon:
                due_or_overdue += 1
            vaccine_rows.append(
                {
                    "id": v.id,
                    "vaccine_name": v.vaccine_name,
                    "dose_label": v.dose_label,
                    "status": "overdue" if is_overdue else v.status,
                    "administered_on": v.administered_on.isoformat() if v.administered_on else None,
                    "next_due_on": v.next_due_on.isoformat() if v.next_due_on else None,
                    "provider": v.provider,
                    "is_overdue": is_overdue,
                    "is_due_soon": is_due_soon,
                }
            )
        return {
            "appointments": [
                {
                    "id": a.id,
                    "title": a.title,
                    "doctor_name": a.doctor_name,
                    "specialty": a.specialty,
                    "clinic": a.clinic,
                    "appointment_at": a.appointment_at.isoformat(),
                }
                for a in upcoming_appts
            ],
            "vaccinations": vaccine_rows,
            "overdue_count": overdue_count,
            "due_or_overdue_count": due_or_overdue,
        }
    except Exception:
        return {
            "appointments": [],
            "vaccinations": [],
            "overdue_count": 0,
            "due_or_overdue_count": 0,
        }


def _collect_wearable_summary(owner) -> dict:
    try:
        from future_modules.models import WearableDailySummary
        from future_modules.services import build_wearable_metric_plan

        plan = build_wearable_metric_plan(owner)
        recent = list(
            WearableDailySummary.objects.filter(owner=owner).order_by("-recorded_on")[:7]
        )
        return {
            "weekly_averages": plan.get("weekly_averages") or {},
            "recent_days": [
                {
                    "recorded_on": row.recorded_on.isoformat(),
                    "steps": row.steps,
                    "sleep_hours": str(row.sleep_hours) if row.sleep_hours is not None else None,
                    "resting_heart_rate": row.resting_heart_rate,
                    "spo2_percent": str(row.spo2_percent) if row.spo2_percent is not None else None,
                    "active_minutes": row.active_minutes,
                }
                for row in recent
            ],
        }
    except Exception:
        return {"weekly_averages": {}, "recent_days": []}
