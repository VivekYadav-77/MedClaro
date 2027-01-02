from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ConnectionsListView,
    DoctorSummaryViewSet,
    EmergencyProfileShareViewSet,
    FamilyCircleViewSet,
    FamilyDashboardView,
    InvitationAcceptView,
    InvitationDeclineView,
    InvitationPreviewView,
    PendingInvitationsView,
    SharedWithMeAskView,
    SharedWithMeDocumentPreviewView,
    SharedWithMeLeaveView,
    SharedWithMeListView,
    SharedWithMeOverviewView,
    SharedWithMeShareBackView,
)

router = DefaultRouter()
router.register("circles", FamilyCircleViewSet, basename="family-circle")
router.register("doctor-summaries", DoctorSummaryViewSet, basename="doctor-summary")
router.register("emergency-shares", EmergencyProfileShareViewSet, basename="emergency-share")

urlpatterns = [
    path("dashboard/", FamilyDashboardView.as_view(), name="family-dashboard"),
    path("invitations/pending/", PendingInvitationsView.as_view(), name="family-invitations-pending"),
    path("invitations/<str:token>/preview/", InvitationPreviewView.as_view(), name="family-invitation-preview"),
    path("invitations/<str:token>/accept/", InvitationAcceptView.as_view(), name="family-invitation-accept"),
    path("invitations/<str:token>/decline/", InvitationDeclineView.as_view(), name="family-invitation-decline"),
    path("connections/", ConnectionsListView.as_view(), name="family-connections"),
    path("shared-with-me/", SharedWithMeListView.as_view(), name="family-shared-with-me"),
    path(
        "shared-with-me/<int:membership_id>/overview/",
        SharedWithMeOverviewView.as_view(),
        name="family-shared-with-me-overview",
    ),
    path(
        "shared-with-me/<int:membership_id>/documents/<int:document_id>/preview/",
        SharedWithMeDocumentPreviewView.as_view(),
        name="family-shared-with-me-document-preview",
    ),
    path(
        "shared-with-me/<int:membership_id>/share-back/",
        SharedWithMeShareBackView.as_view(),
        name="family-shared-with-me-share-back",
    ),
    path(
        "shared-with-me/<int:membership_id>/ask/",
        SharedWithMeAskView.as_view(),
        name="family-shared-with-me-ask",
    ),
    path(
        "shared-with-me/<int:membership_id>/leave/",
        SharedWithMeLeaveView.as_view(),
        name="family-shared-with-me-leave",
    ),
    path("", include(router.urls)),
]
