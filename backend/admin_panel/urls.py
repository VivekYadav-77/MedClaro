from django.urls import path

from .views import (
    AdminAuditLogsView,
    AdminEducationDetailView,
    AdminEducationListCreateView,
    AdminFutureScopeView,
    AdminOverviewView,
    AdminPartnerBoundaryDetailView,
    AdminPartnerConnectionDetailView,
    AdminPartnerConnectionListCreateView,
    AdminSystemHealthView,
    AdminUserDetailView,
    AdminUsersListView,
)


urlpatterns = [
    path("overview/", AdminOverviewView.as_view(), name="admin-overview"),
    path("users/", AdminUsersListView.as_view(), name="admin-users-list"),
    path("users/<int:pk>/", AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("future-scope/", AdminFutureScopeView.as_view(), name="admin-future-scope"),
    path(
        "future-scope/boundaries/<int:pk>/",
        AdminPartnerBoundaryDetailView.as_view(),
        name="admin-future-boundary-detail",
    ),
    path(
        "future-scope/partners/",
        AdminPartnerConnectionListCreateView.as_view(),
        name="admin-future-partners",
    ),
    path(
        "future-scope/partners/<int:pk>/",
        AdminPartnerConnectionDetailView.as_view(),
        name="admin-future-partner-detail",
    ),
    path("education/", AdminEducationListCreateView.as_view(), name="admin-education"),
    path("education/<int:pk>/", AdminEducationDetailView.as_view(), name="admin-education-detail"),
    path("system-health/", AdminSystemHealthView.as_view(), name="admin-system-health"),
    path("audit-logs/", AdminAuditLogsView.as_view(), name="admin-audit-logs"),
]
