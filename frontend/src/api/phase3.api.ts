export interface Phase3RequestOptions {
  token: string;
  baseUrl?: string;
}

function getBase(baseUrl?: string): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL;
  // The paths below already include /api/v1, so strip a trailing /api/v1 from
  // the configured base URL (getBaseUrl() returns the full API root).
  return (baseUrl ?? envBase ?? '')
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/, '');
}

async function requestJson<T>(
  path: string,
  opts: Phase3RequestOptions,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${getBase(opts.baseUrl)}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.token}`,
      ...(init.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const phase3Api = {
  getClientValueSummary(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    const q = clientCompanyId ? `?clientCompanyId=${encodeURIComponent(clientCompanyId)}` : '';
    return requestJson<{ ok: boolean; clientValue?: any; clients: any[] }>(`/api/v1/client-value/summary${q}`, opts);
  },
  getClientValue(opts: Phase3RequestOptions, clientCompanyId: string) {
    return requestJson<{ ok: boolean; clientValue: any }>(`/api/v1/client-value/${encodeURIComponent(clientCompanyId)}`, opts);
  },
  getSlaPolicies(opts: Phase3RequestOptions) {
    return requestJson<{ ok: boolean; policies: any[] }>('/api/v1/sla/policies', opts);
  },
  createSlaPolicy(opts: Phase3RequestOptions, payload: Record<string, unknown>) {
    return requestJson<{ ok: boolean; policy: any }>('/api/v1/sla/policies', opts, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getSlaCompliance(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    const q = clientCompanyId ? `?clientCompanyId=${encodeURIComponent(clientCompanyId)}` : '';
    return requestJson<{ ok: boolean; sla: any }>(`/api/v1/sla/compliance${q}`, opts);
  },
  evaluateSla(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    return requestJson<{ ok: boolean; emittedAlerts: number; report: any }>('/api/v1/sla/evaluate', opts, {
      method: 'POST',
      body: JSON.stringify({ clientCompanyId: clientCompanyId ?? null }),
    });
  },
  getDocCollectionStatus(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    const q = clientCompanyId ? `?clientCompanyId=${encodeURIComponent(clientCompanyId)}` : '';
    return requestJson<{ ok: boolean; docCollection: any }>(`/api/v1/doc-collection/status${q}`, opts);
  },
  sendDocReminders(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    return requestJson<{ ok: boolean; remindersSent: number; updatedToDocsPending: number }>('/api/v1/doc-collection/remind', opts, {
      method: 'POST',
      body: JSON.stringify({ clientCompanyId: clientCompanyId ?? null }),
    });
  },
  getSchedules(opts: Phase3RequestOptions, clientCompanyId?: string | null) {
    const q = clientCompanyId ? `?clientCompanyId=${encodeURIComponent(clientCompanyId)}` : '';
    return requestJson<{ ok: boolean; schedules: any[] }>(`/api/v1/operations/schedules${q}`, opts);
  },
  createSchedule(opts: Phase3RequestOptions, payload: Record<string, unknown>) {
    return requestJson<{ ok: boolean; schedule: any }>('/api/v1/operations/schedules', opts, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  runSchedule(opts: Phase3RequestOptions, scheduleId: string) {
    return requestJson<{ ok: boolean; createdServiceRequestId: string }>(`/api/v1/operations/schedules/${encodeURIComponent(scheduleId)}/run`, opts, {
      method: 'POST',
    });
  },
  runDueSchedules(opts: Phase3RequestOptions) {
    return requestJson<{ ok: boolean; executedCount: number; createdServiceRequestIds: string[] }>('/api/v1/operations/run-due', opts, {
      method: 'POST',
    });
  },
  getRenewals(opts: Phase3RequestOptions, clientCompanyId?: string | null, windowDays = 30) {
    const params = new URLSearchParams({ windowDays: String(windowDays) });
    if (clientCompanyId) params.set('clientCompanyId', clientCompanyId);
    return requestJson<{ ok: boolean; retention: any }>(`/api/v1/retention/renewals?${params.toString()}`, opts);
  },
  triggerRenewalNotifications(opts: Phase3RequestOptions, clientCompanyId?: string | null, windowDays = 30) {
    return requestJson<{ ok: boolean; notificationsSent: number; retention: any }>('/api/v1/retention/notify', opts, {
      method: 'POST',
      body: JSON.stringify({ clientCompanyId: clientCompanyId ?? null, windowDays }),
    });
  },
  getInsightsSummary(opts: Phase3RequestOptions) {
    return requestJson<{ ok: boolean; insights: any }>('/api/v1/insights/summary', opts);
  },
  listEscalations(opts: Phase3RequestOptions, params?: { clientCompanyId?: string | null; status?: string | null }) {
    const sp = new URLSearchParams();
    if (params?.clientCompanyId) sp.set('clientCompanyId', params.clientCompanyId);
    if (params?.status) sp.set('status', params.status);
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return requestJson<{ ok: boolean; escalations: any[] }>(`/api/v1/escalations${qs}`, opts);
  },
  createEscalation(opts: Phase3RequestOptions, payload: Record<string, unknown>) {
    return requestJson<{ ok: boolean; escalation: any }>('/api/v1/escalations', opts, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  resolveEscalation(opts: Phase3RequestOptions, escalationId: string, resolutionNotes: string) {
    return requestJson<{ ok: boolean; escalation: any }>(`/api/v1/escalations/${encodeURIComponent(escalationId)}/resolve`, opts, {
      method: 'PATCH',
      body: JSON.stringify({ resolutionNotes }),
    });
  },
};