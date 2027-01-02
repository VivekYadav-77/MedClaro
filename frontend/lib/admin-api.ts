import { apiGet, apiJson } from "@/lib/api";

export type AdminOverview = {
  users: {
    total: number;
    active_accounts: number;
    active_7d: number;
    active_30d: number;
    staff_count: number;
    new_7d: number;
  };
  platform: {
    documents_total: number;
    documents_by_type: Array<{ document_type: string; count: number }>;
    report_analyses_completed: number;
    prescription_analyses_completed: number;
    family_circles_active: number;
    emergency_shares_active: number;
  };
  care_modules: {
    vaccinations: number;
    appointments: number;
    insurance_policies: number;
    second_opinions: number;
    womens_health_records: number;
    child_profiles: number;
    wearable_summaries: number;
    education_articles: number;
  };
  future_scope: {
    hidden_modules: string[];
    partner_boundaries: number;
    partner_records: number;
  };
  recent_users: Array<{
    id: number;
    username: string;
    email: string;
    first_name: string;
    last_name: string;
    is_active: boolean;
    is_staff: boolean;
    date_joined: string;
  }>;
  recent_admin_logs: Array<{
    id: number;
    actor: string;
    action: string;
    target_type: string;
    summary: string;
    created_at: string;
  }>;
};

export type AdminUserRow = {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  date_joined: string;
  last_login: string | null;
  document_count: number;
  profile_completion: number;
};

export type AdminPartnerBoundary = {
  id: number;
  partner_type: "hospital" | "pharmacy" | "appointment" | "insurance";
  inbound_data: string[];
  outbound_data: string[];
  consent_required: boolean;
  permission_boundary: string;
  audit_events: string[];
  status: string;
};

export type AdminPartnerConnection = {
  id: number;
  owner: number;
  owner_username: string;
  partner_type: "hospital" | "pharmacy" | "appointment" | "insurance";
  provider_name: string;
  consent_scopes: string[];
  shared_document_ids: number[];
  status: "active" | "paused" | "revoked";
  last_shared_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
};

export type AdminRoadmapModule = {
  module_key: string;
  priority: string;
  status: string;
  visibility: "admin_future_scope" | "platform_live";
  exposed_to_users: boolean;
  user_value: string;
  dependencies: string[];
  profile_connections: string[];
  timeline_event_types: string[];
  release_notes: string[];
};

export type AdminFutureScope = {
  future_scope_notice: string;
  boundaries: AdminPartnerBoundary[];
  partner_connections: AdminPartnerConnection[];
  roadmap: AdminRoadmapModule[];
};

export type AdminEducationItem = {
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
  created_at: string;
};

export type AdminSystemHealth = {
  database: { status: string; engine: string };
  security: {
    debug: boolean;
    django_default_admin_disabled: boolean;
    allowed_hosts_count: number;
    cors_origins_count: number;
    secure_ssl_redirect: boolean;
    session_cookie_secure: boolean;
    csrf_cookie_secure: boolean;
    hsts_seconds: number;
  };
  storage: {
    media_root_exists: boolean;
    file_count: number;
    total_bytes: number;
  };
  gemini_modules: Array<{
    module: string;
    model: string;
    configured: boolean;
    env_var: string;
  }>;
  blueprint_module_count: number;
};

export type AdminAuditEntry = {
  id: string;
  source: "admin" | "ecosystem";
  actor: string;
  module: string;
  action: string;
  summary: string;
  created_at: string;
};

export type ReadinessPlan = {
  testing_strategy: {
    backend: {
      command: string;
      coverage_targets: Array<{ area: string; coverage: string[]; status: string }>;
      permission_tests: string[];
    };
    frontend: {
      command: string;
      critical_flows: string[];
      recommended_tools: string[];
    };
    ai_mocks: {
      strategy: string;
      modules: string[];
      assertions: string[];
    };
  };
  security_hardening: {
    checklist: string[];
    headers_and_cookies: string[];
    data_access: string;
  };
  observability_plan: {
    events: string[];
    minimum_alerts: string[];
    logging_policy: string;
  };
  deployment_plan: {
    environments: string[];
    backend: string[];
    frontend: string[];
    secrets: string[];
  };
  backup_restore_plan: {
    postgresql: string[];
    media: string[];
  };
  disclaimers: {
    medical: string;
    privacy: string;
    urgent_care: string;
  };
  release_checklist: Array<{ item: string; owner: string; required: boolean }>;
};

export const adminApi = {
  overview: (token: string) => apiGet<AdminOverview>("/admin/overview/", token),
  listUsers: (token: string, params?: { q?: string; role?: string; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.role) qs.set("role", params.role);
    if (params?.status) qs.set("status", params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiGet<AdminUserRow[]>(`/admin/users/${suffix}`, token);
  },
  updateUser: (id: number, body: { is_active?: boolean; is_staff?: boolean }, token: string) =>
    apiJson<AdminUserRow>(`/admin/users/${id}/`, { method: "PATCH", token, body }),
  futureScope: (token: string) => apiGet<AdminFutureScope>("/admin/future-scope/", token),
  updateBoundary: (
    id: number,
    body: { status?: string; permission_boundary?: string; consent_required?: boolean },
    token: string
  ) =>
    apiJson<AdminPartnerBoundary>(`/admin/future-scope/boundaries/${id}/`, {
      method: "PATCH",
      token,
      body
    }),
  createPartner: (body: unknown, token: string) =>
    apiJson<AdminPartnerConnection>("/admin/future-scope/partners/", {
      method: "POST",
      token,
      body
    }),
  updatePartner: (id: number, body: unknown, token: string) =>
    apiJson<AdminPartnerConnection>(`/admin/future-scope/partners/${id}/`, {
      method: "PATCH",
      token,
      body
    }),
  deletePartner: (id: number, token: string) =>
    apiJson<null>(`/admin/future-scope/partners/${id}/`, { method: "DELETE", token }),
  listEducation: (token: string) => apiGet<AdminEducationItem[]>("/admin/education/", token),
  createEducation: (body: unknown, token: string) =>
    apiJson<AdminEducationItem>("/admin/education/", { method: "POST", token, body }),
  updateEducation: (id: number, body: unknown, token: string) =>
    apiJson<AdminEducationItem>(`/admin/education/${id}/`, { method: "PATCH", token, body }),
  deleteEducation: (id: number, token: string) =>
    apiJson<null>(`/admin/education/${id}/`, { method: "DELETE", token }),
  systemHealth: (token: string) => apiGet<AdminSystemHealth>("/admin/system-health/", token),
  auditLogs: (token: string, params?: { source?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.source) qs.set("source", params.source);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiGet<AdminAuditEntry[]>(`/admin/audit-logs/${suffix}`, token);
  },
  readinessPlan: (token: string) => apiGet<ReadinessPlan>("/release-readiness/plan/", token)
};
