import { api, getToken, getBaseUrl } from '../../../api.js';
import { paymentsApi } from '../../../services/payments.service.js';
import { departmentsApi } from '../../../services/departments.service.js';
import { phase3Api } from '../../../api/phase3.api';

/**
 * ADMIN application API layer. Every call goes through the central `api()`
 * client (JWT, configurable base URL, shared error format) or reuses the
 * existing service modules — no duplicated authentication, no invented
 * endpoints. Admin-only routes surface the backend's real error when the
 * signed-in account lacks permission.
 */
function phase3Opts() {
  return { token: getToken() || '', baseUrl: getBaseUrl() };
}

export const adminApi = {
  /* People */
  users: () => api('/users').then((r) => r.users || []),
  listUsers: (queryString = '') => api('/users' + (queryString ? '?' + queryString : '')),
  createUser: (body) => api('/users', { method: 'POST', body }),
  updateUser: (id, patch) => api('/users/' + encodeURIComponent(id), { method: 'PATCH', body: patch }),
  rejectAccess: (id, reason) =>
    api('/users/' + encodeURIComponent(id) + '/reject-access', { method: 'POST', body: { reason } }),
  clients: () => api('/clients').then((r) => r.clients || []),
  onboardClient: (body) => api('/clients/onboard', { method: 'POST', body }),

  /* Operations */
  serviceRequests: () => api('/service-requests').then((r) => r.serviceRequests || []),
  subscriptions: () => api('/subscriptions').then((r) => r.subscriptions || []),
  approvals: () => api('/approvals?limit=200').then((r) => r.approvals || []),
  decideApproval: (approvalId, decision, comment) =>
    api('/approvals/' + encodeURIComponent(approvalId) + '/' + (decision === 'approved' ? 'approve' : 'reject'), {
      method: 'POST',
      body: { comment: comment || undefined },
    }),
  executions: () => api('/agents/executions').then((r) => r.executions || []),
  agentStatus: () => api('/agents/status'),
  departmentsCases: (department) => departmentsApi.listCases(department),
  catalog: () => departmentsApi.listServices(),

  /* Finance */
  invoices: () => api('/invoices?limit=200').then((r) => r.invoices || []),
  billingLedger: (status) =>
    api('/billing/ledger' + (status ? '?status=' + encodeURIComponent(status) : '')).then((r) => ({
      entries: r.entries || [],
      summary: r.summary || null,
    })),
  payments: (status) => paymentsApi.list(status ? { status } : { limit: 100 }),
  refundPayment: (paymentId, reason) => paymentsApi.requestRefund(paymentId, reason),
  policies: () => api('/policies').then((r) => r.policies || []),
  exportInvoiceCsv: (month) =>
    api('/reports/export?format=csv' + (month ? '&month=' + encodeURIComponent(month) : ''), { raw: true }),
  exportLedgerCsv: () => api('/billing/ledger/export.csv', { raw: true }),
  complianceReport: (month) =>
    api('/reports/compliance' + (month ? '?month=' + encodeURIComponent(month) : '')).then((r) => r.report && r.report.content),

  /* Governance */
  auditLogs: () => api('/audit-logs?limit=200').then((r) => r.logs || []),
  company: () => api('/companies/current').then((r) => r.company),
  saveCompany: (body) => api('/companies/current', { method: 'PATCH', body }),

  /* Phase-3 operations (SLA, escalations) through the existing phase3 client */
  slaCompliance: () => phase3Api.getSlaCompliance(phase3Opts()).then((r) => r.sla),
  slaPolicies: () => phase3Api.getSlaPolicies(phase3Opts()).then((r) => r.policies || []),
  escalations: (status) => phase3Api.listEscalations(phase3Opts(), status ? { status } : undefined).then((r) => r.escalations || []),
  resolveEscalation: (id, notes) => phase3Api.resolveEscalation(phase3Opts(), id, notes),
};
