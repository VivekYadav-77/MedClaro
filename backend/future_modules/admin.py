from django.contrib import admin

from .models import (
    Appointment,
    ChildGrowthMeasurement,
    ChildGrowthProfile,
    EcosystemAuditEvent,
    FutureModuleRoadmap,
    HealthEducationContent,
    InsurancePolicy,
    PartnerConnection,
    PartnerIntegrationBoundary,
    SecondOpinionRequest,
    UserEducationState,
    VaccinationRecord,
    WearableDailySummary,
    WearableIntegrationPlan,
    WomensHealthRecord,
)


admin.site.register(FutureModuleRoadmap)
admin.site.register(VaccinationRecord)
admin.site.register(WomensHealthRecord)
admin.site.register(ChildGrowthProfile)
admin.site.register(ChildGrowthMeasurement)
admin.site.register(InsurancePolicy)
admin.site.register(SecondOpinionRequest)
admin.site.register(Appointment)
admin.site.register(HealthEducationContent)
admin.site.register(UserEducationState)
admin.site.register(WearableIntegrationPlan)
admin.site.register(WearableDailySummary)
admin.site.register(PartnerIntegrationBoundary)
admin.site.register(PartnerConnection)
admin.site.register(EcosystemAuditEvent)
