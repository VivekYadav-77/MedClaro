from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import JournalEntryViewSet, LifestylePlanViewSet, SymptomLogViewSet, WeeklyProgressView

router = DefaultRouter()
router.register("symptoms", SymptomLogViewSet, basename="symptom-log")
router.register("journal", JournalEntryViewSet, basename="journal-entry")
router.register("plans", LifestylePlanViewSet, basename="lifestyle-plan")

urlpatterns = [
    path("weekly-progress/", WeeklyProgressView.as_view(), name="daily-weekly-progress"),
    path("", include(router.urls)),
]
