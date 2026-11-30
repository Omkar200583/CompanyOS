import { api, getToken, getBaseUrl } from '../../../api.js';
import { roleServices } from '../../../services/roles.service.js';
import { departmentsApi } from '../../../services/departments.service.js';
import { phase3Api } from '../../../api/phase3.api';

/**
 * MANAGER application API layer. Team data via /users, operations via the
 * service-request/workbench contracts, SLA & escalations via the existing
 * phase3 client. Central api client only — no token duplication.
 */
function phase3Opts() {
  return { token: getToken() || '', baseUrl: getBaseUrl() };
}

export const managerApi = {
  team: () => roleServices.teamMembers(),
  updateMember: (id, patch) => roleServices.updateMember(id, patch),
  createMember: (body) => roleServices.createMember(body),
  queue: (status = 'AWAITING_EXPERT') => roleServices.employeeQueue(status),
  requests: () => roleServices.allRequests(),
  cases: (department) => departmentsApi.listCases(department),
  catalog: () => departmentsApi.listServices(),
  clients: () => api('/clients').then((r) => r.clients || []),
  onboardClient: (body) => api('/clients/onboard', { method: 'POST', body }),
  createRequest: (body) => api('/service-requests', { method: 'POST', body }),
  approvals: () => api('/approvals?limit=200').then((r) => r.approvals || []),
  decideApproval: (approvalId, decision, comment) =>
    api('/approvals/' + encodeURIComponent(approvalId) + '/' + (decision === 'approved' ? 'approve' : 'reject'), {
      method: 'POST',
      body: { comment: comment || undefined },
    }),
  slaCompliance: () => phase3Api.getSlaCompliance(phase3Opts()).then((r) => r.sla),
  slaPolicies: () => phase3Api.getSlaPolicies(phase3Opts()).then((r) => r.policies || []),
  escalations: (status) =>
    phase3Api.listEscalations(phase3Opts(), status ? { status } : undefined).then((r) => r.escalations || []),
  resolveEscalation: (id, notes) => phase3Api.resolveEscalation(phase3Opts(), id, notes),
};
