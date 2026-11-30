import { api } from '../api.js';

export const complianceService = {
  getOverview: () => api('/compliance/overview'),
  createCheck: (payload) => api('/compliance/checks', { method: 'POST', body: payload }),
  listChecks: () => api('/departments/GST_COMPLIANCE/cases'),
  getPolicies: () => api('/policies'),
  getAuditLogs: () => api('/audit-logs?limit=200'),
  getSlaCompliance: () => api('/sla/compliance'),
};
