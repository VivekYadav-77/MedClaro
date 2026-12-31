import { apiForm, apiGet, apiJson } from "@/lib/api";

export type VaccinationRecord = {
  id: number;
  child: number | null;
  child_name: string | null;
  vaccine_name: string;
  dose_label: string;
  administered_on: string | null;
  next_due_on: string | null;
  status: "scheduled" | "completed" | "overdue" | "skipped";
  provider: string;
  document_id: number | null;
  reminder_enabled: boolean;
  reminder_rules: string[];
  notes: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type WomensHealthRecord = {
  id: number;
  record_type: "period" | "pregnancy" | "pcos" | "menopause" | "iron" | "calcium";
  record_date: string;
  cycle_day: number | null;
  symptoms: string[];
  metrics: Record<string, unknown>;
  doctor_discussion_points: string[];
  notes: string;
  created_at: string;
  updated_at: string;
};

export type ChildGrowthMeasurement = {
  id: number;
  measured_on: string;
  height_cm: string | null;
  weight_kg: string | null;
  head_circumference_cm: string | null;
  percentile_notes: string[];
  doctor_prompts: string[];
  created_at: string;
};

export type ChildGrowthProfile = {
  id: number;
  child_name: string;
  date_of_birth: string;
  sex: string;
  blood_group: string;
  pediatrician: string;
  notes: string;
  measurements: ChildGrowthMeasurement[];
  vaccination_count: number;
  created_at: string;
  updated_at: string;
};

export type InsurancePolicy = {
  id: number;
  provider_name: string;
  policy_number: string;
  coverage_type: string;
  valid_from: string | null;
  valid_until: string | null;
  emergency_claim_phone: string;
  document_ids: number[];
  coverage_summary: Record<string, unknown>;
  share_in_emergency: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type SecondOpinionRequest = {
  id: number;
  summary_title: string;
  concern: string;
  related_document_ids: number[];
  related_timeline_event_ids: number[];
  discussion_points: string[];
  questions_to_ask: string[];
  relevant_findings: string[];
  missing_tests_to_discuss: string[];
  safety_language: string[];
  status: string;
  ai_generated: boolean;
  model_name: string;
  prompt_version: string;
  created_at: string;
  updated_at: string;
};

export type Appointment = {
  id: number;
  title: string;
  doctor_name: string;
  specialty: string;
  clinic: string;
  doctor_phone: string;
  appointment_at: string;
  visit_reason: string;
  status: "upcoming" | "completed" | "cancelled";
  prepared_questions: string[];
  doctor_summary_id: number | null;
  second_opinion_id: number | null;
  document_ids: number[];
  share_in_emergency: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type EducationItem = {
  id: number;
  title: string;
  content_type: "biomarker" | "condition" | "food" | "exercise" | "video" | "article";
  audience: string;
  summary: string;
  tags: string[];
  related_profile_fields: string[];
  medical_review_status: string;
  source_note: string;
  reading_minutes: number;
  language: string;
  is_recommended: boolean;
  match_reasons: string[];
  is_saved: boolean;
  is_read: boolean;
};

export type WearablePlan = {
  id: number;
  provider: string;
  metrics: string[];
  sync_frequency: string;
  consent_scopes: string[];
  is_active: boolean;
  last_sync_status: string;
  last_synced_at: string | null;
  created_at: string;
};

export type WearableDailySummary = {
  id: number;
  plan: number | null;
  recorded_on: string;
  steps: number | null;
  sleep_hours: string | null;
  resting_heart_rate: number | null;
  spo2_percent: string | null;
  weight_kg: string | null;
  active_minutes: number | null;
  source: "manual" | "csv_import";
  created_at: string;
};

export type WearableStrategy = {
  supported_metrics: string[];
  consent_scopes: string[];
  timeline_policy: string;
  assistant_policy: string;
  integration_mode: string;
  connected_plans: WearablePlan[];
  weekly_averages: {
    avg_steps: number | null;
    avg_sleep_hours: number | null;
    avg_resting_heart_rate: number | null;
    avg_spo2_percent: number | null;
    total_active_minutes: number;
    latest_weight_kg: number | null;
  };
  recent_count: number;
};

export type PartnerBoundary = {
  id: number;
  partner_type: "hospital" | "pharmacy" | "appointment" | "insurance";
  inbound_data: string[];
  outbound_data: string[];
  consent_required: boolean;
  permission_boundary: string;
  audit_events: string[];
  status: string;
};

export type PartnerConnection = {
  id: number;
  partner_type: "hospital" | "pharmacy" | "appointment" | "insurance";
  provider_name: string;
  consent_scopes: string[];
  shared_document_ids: number[];
  status: "active" | "paused" | "revoked";
  last_shared_at: string | null;
  notes: string;
  created_at: string;
};

export type PreventiveOverview = {
  checklist: Array<{
    id: string;
    tone: "attention" | "info" | "success" | "neutral";
    title: string;
    detail: string;
    href: string;
    cta: string;
  }>;
  counts: {
    vaccinations: number;
    overdue_vaccines: number;
    due_soon_vaccines: number;
    upcoming_appointments: number;
    insurance_policies: number;
    emergency_insurance_shared: number;
    second_opinions: number;
    womens_health_records: number;
    child_profiles: number;
    wearable_summaries: number;
    partner_connections: number;
  };
  recommended_education: EducationItem[];
  safety_note: string;
};

export type EcosystemAuditEvent = {
  id: number;
  module: string;
  action: string;
  summary: string;
  created_at: string;
};

export type EcosystemStatus = {
  modules: Array<{
    module_key: string;
    priority: string;
    status: string;
    user_value: string;
    record_count: number;
    href: string;
    release_notes: string[];
    timeline_event_types: string[];
  }>;
};

export const futureApi = {
  preventiveOverview: (token: string) =>
    apiGet<PreventiveOverview>("/future-modules/preventive-overview/", token),
  status: (token: string) =>
    apiGet<EcosystemStatus>("/future-modules/status/", token),
  auditEvents: (token: string) =>
    apiGet<EcosystemAuditEvent[]>("/future-modules/audit-events/", token),

  // Vaccinations
  listVaccinations: (token: string) =>
    apiGet<VaccinationRecord[]>("/future-modules/vaccinations/", token),
  createVaccination: (body: unknown, token: string) =>
    apiJson<VaccinationRecord>("/future-modules/vaccinations/", { method: "POST", token, body }),
  updateVaccination: (id: number, body: unknown, token: string) =>
    apiJson<VaccinationRecord>(`/future-modules/vaccinations/${id}/`, { method: "PATCH", token, body }),
  markVaccinationCompleted: (id: number, token: string, administered_on?: string) =>
    apiJson<VaccinationRecord>(`/future-modules/vaccinations/${id}/mark-completed/`, {
      method: "POST",
      token,
      body: administered_on ? { administered_on } : {}
    }),
  deleteVaccination: (id: number, token: string) =>
    apiJson<null>(`/future-modules/vaccinations/${id}/`, { method: "DELETE", token }),

  // Appointments
  listAppointments: (token: string) =>
    apiGet<Appointment[]>("/future-modules/appointments/", token),
  createAppointment: (body: unknown, token: string) =>
    apiJson<Appointment>("/future-modules/appointments/", { method: "POST", token, body }),
  updateAppointment: (id: number, body: unknown, token: string) =>
    apiJson<Appointment>(`/future-modules/appointments/${id}/`, { method: "PATCH", token, body }),
  deleteAppointment: (id: number, token: string) =>
    apiJson<null>(`/future-modules/appointments/${id}/`, { method: "DELETE", token }),

  // Insurance
  listInsurance: (token: string) =>
    apiGet<InsurancePolicy[]>("/future-modules/insurance/", token),
  createInsurance: (body: unknown, token: string) =>
    apiJson<InsurancePolicy>("/future-modules/insurance/", { method: "POST", token, body }),
  updateInsurance: (id: number, body: unknown, token: string) =>
    apiJson<InsurancePolicy>(`/future-modules/insurance/${id}/`, { method: "PATCH", token, body }),
  deleteInsurance: (id: number, token: string) =>
    apiJson<null>(`/future-modules/insurance/${id}/`, { method: "DELETE", token }),

  // Second Opinion AI
  listSecondOpinions: (token: string) =>
    apiGet<SecondOpinionRequest[]>("/future-modules/second-opinions/", token),
  createSecondOpinion: (body: unknown, token: string) =>
    apiJson<SecondOpinionRequest>("/future-modules/second-opinions/", { method: "POST", token, body }),
  deleteSecondOpinion: (id: number, token: string) =>
    apiJson<null>(`/future-modules/second-opinions/${id}/`, { method: "DELETE", token }),

  // Women's Health
  listWomensHealth: (token: string) =>
    apiGet<WomensHealthRecord[]>("/future-modules/womens-health/", token),
  createWomensHealth: (body: unknown, token: string) =>
    apiJson<WomensHealthRecord>("/future-modules/womens-health/", { method: "POST", token, body }),
  deleteWomensHealth: (id: number, token: string) =>
    apiJson<null>(`/future-modules/womens-health/${id}/`, { method: "DELETE", token }),

  // Child Growth
  listChildren: (token: string) =>
    apiGet<ChildGrowthProfile[]>("/future-modules/children/", token),
  createChild: (body: unknown, token: string) =>
    apiJson<ChildGrowthProfile>("/future-modules/children/", { method: "POST", token, body }),
  deleteChild: (id: number, token: string) =>
    apiJson<null>(`/future-modules/children/${id}/`, { method: "DELETE", token }),
  addChildMeasurement: (childId: number, body: unknown, token: string) =>
    apiJson<ChildGrowthMeasurement>(`/future-modules/children/${childId}/measurements/`, {
      method: "POST",
      token,
      body
    }),
  deleteChildMeasurement: (childId: number, measurementId: number, token: string) =>
    apiJson<null>(`/future-modules/children/${childId}/measurements/${measurementId}/`, {
      method: "DELETE",
      token
    }),

  // Education
  listEducation: (token: string, params?: { q?: string; type?: string; recommended?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.type) qs.set("type", params.type);
    if (params?.recommended) qs.set("recommended", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiGet<EducationItem[]>(`/future-modules/education-library/${suffix}`, token);
  },
  updateEducationState: (id: number, body: { is_saved?: boolean; is_read?: boolean }, token: string) =>
    apiJson<{ content_id: number; is_saved: boolean; is_read: boolean }>(
      `/future-modules/education-library/${id}/state/`,
      { method: "POST", token, body }
    ),

  // Wearables & Partners
  wearableStrategy: (token: string) =>
    apiGet<WearableStrategy>("/future-modules/wearables/strategy/", token),
  listWearablePlans: (token: string) =>
    apiGet<WearablePlan[]>("/future-modules/wearables/", token),
  createWearablePlan: (body: unknown, token: string) =>
    apiJson<WearablePlan>("/future-modules/wearables/", { method: "POST", token, body }),
  deleteWearablePlan: (id: number, token: string) =>
    apiJson<null>(`/future-modules/wearables/${id}/`, { method: "DELETE", token }),
  listWearableSummaries: (token: string) =>
    apiGet<WearableDailySummary[]>("/future-modules/wearables/summaries/", token),
  saveWearableSummary: (body: unknown, token: string) =>
    apiJson<WearableDailySummary>("/future-modules/wearables/summaries/", { method: "POST", token, body }),
  deleteWearableSummary: (id: number, token: string) =>
    apiJson<null>(`/future-modules/wearables/summaries/${id}/`, { method: "DELETE", token }),
  importWearableCsvFile: (file: File, token: string, planId?: number) => {
    const fd = new FormData();
    fd.append("file", file);
    if (planId) fd.append("plan_id", String(planId));
    return apiForm<{ imported: number; updated: number; skipped: number; errors: string[] }>(
      "/future-modules/wearables/summaries/import-csv/",
      { method: "POST", token, body: fd }
    );
  },
  listPartnerBoundaries: (token: string) =>
    apiGet<PartnerBoundary[]>("/future-modules/integration-boundaries/", token),
  listPartnerConnections: (token: string) =>
    apiGet<PartnerConnection[]>("/future-modules/partner-connections/", token),
  createPartnerConnection: (body: unknown, token: string) =>
    apiJson<PartnerConnection>("/future-modules/partner-connections/", { method: "POST", token, body }),
  updatePartnerConnection: (id: number, body: unknown, token: string) =>
    apiJson<PartnerConnection>(`/future-modules/partner-connections/${id}/`, { method: "PATCH", token, body }),
  deletePartnerConnection: (id: number, token: string) =>
    apiJson<null>(`/future-modules/partner-connections/${id}/`, { method: "DELETE", token })
};
