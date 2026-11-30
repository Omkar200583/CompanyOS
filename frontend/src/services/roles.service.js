import { api } from '../api.js';

/**
 * Role workspace services. Endpoints follow the conventions already used by
 * the existing store actions (workbench queue, users, service requests,
 * subscriptions, notifications) plus `/vendor/*` contracts for the vendor
 * experience. Where a route belongs to a newer backend, calls fail with the
 * backend's real error and the UI surfaces it — nothing is faked.
 */
export const roleServices = {
  /* ---------- Employee (firm staff) ---------- */
  /** Queue of deliverables/engagements assigned for expert work. */
  employeeQueue: (status = 'AWAITING_EXPERT') =>
    api('/workbench/queue?status=' + encodeURIComponent(status)).then((r) => r.items || []),
  /** Service requests across departments the employee works on. */
  employeeRequests: () => api('/service-requests').then((r) => r.serviceRequests || []),
  /** Department cases (work items) scoped to the employee's firm. */
  employeeCases: () => api('/departments').then((r) => r.cases || r.items || []),
  submitExpertDecision: (serviceRequestId, body) =>
    api('/workbench/deliverables/' + encodeURIComponent(serviceRequestId) + '/decision', { method: 'POST', body }),

  /* ---------- Manager ---------- */
  teamMembers: () => api('/users').then((r) => r.users || []),
  updateMember: (id, patch) => api('/users/' + encodeURIComponent(id), { method: 'PATCH', body: patch }),
  createMember: (body) => api('/users', { method: 'POST', body }),
  slaCompliance: (clientCompanyId) =>
    api('/sla/compliance' + (clientCompanyId ? '?clientCompanyId=' + encodeURIComponent(clientCompanyId) : '')).then(
      (r) => r.sla,
    ),
  /** All service requests for workflow monitoring. */
  allRequests: () => api('/service-requests').then((r) => r.serviceRequests || []),

  /* ---------- Vendor ---------- */
  vendorProfile: () => api('/vendor/profile').then((r) => r.vendor || r),
  updateVendorProfile: (body) => api('/vendor/profile', { method: 'PATCH', body }),
  /** Public customer sign-up: creates a client org + CLIENT_ADMIN and returns a session. */
  registerClient: (body) => api('/clients/register', { method: 'POST', body }),
  /** Staff (manager / employee) access request — role is assigned by a firm admin, never by the client. */
  requestStaffAccess: (body) => api('/auth/request-access', { method: 'POST', body }),
  /** Vendor registration (only when the backend supports self-registration). */
  registerVendor: (body) => api('/vendor/register', { method: 'POST', body }),
  vendorAgreements: () => api('/vendor/agreements').then((r) => r.agreements || []),
  vendorAssignedWork: () => api('/vendor/assignments').then((r) => r.assignments || r.items || []),
  vendorRequests: () => api('/vendor/requests').then((r) => r.requests || []),
  vendorDeliverables: () => api('/vendor/deliverables').then((r) => r.deliverables || []),
  vendorPayments: () => api('/vendor/payments').then((r) => r.payments || r.entries || []),

  /* ---------- Shared ---------- */
  notifications: () => api('/notifications').then((r) => r.notifications || []),
  documents: () => api('/documents').then((r) => r.documents || []),
};
