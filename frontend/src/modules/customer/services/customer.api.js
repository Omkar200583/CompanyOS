import { api } from '../../../api.js';
import { paymentsApi, downloadInvoicePdf } from '../../../services/payments.service.js';
import { departmentsApi } from '../../../services/departments.service.js';

/**
 * CUSTOMER application API layer — the client-side service portal. All calls
 * use the central `api()` client (JWT, configurable base URL, shared error
 * format) and the existing payments/departments services. Endpoints are the
 * ones the platform already defines (client portal contracts); nothing is
 * invented, and unavailable routes surface their real errors.
 */
export const customerApi = {
  /* Catalog & subscriptions */
  catalog: () => departmentsApi.listServices(),
  subscriptions: () => api('/subscriptions').then((r) => r.subscriptions || []),
  subscribe: (body) => api('/subscriptions', { method: 'POST', body }),

  /* Service requests */
  requests: () => api('/service-requests').then((r) => r.serviceRequests || []),
  request: (requestId) => api('/service-requests/' + encodeURIComponent(requestId)),
  requestStatus: (requestId) =>
    api('/service-requests/' + encodeURIComponent(requestId) + '/status'),
  requestDeliverable: (requestId) =>
    api('/service-requests/' + encodeURIComponent(requestId) + '/deliverable').then((r) => r.deliverable),
  requestExecution: (requestId) =>
    api('/service-requests/' + encodeURIComponent(requestId) + '/execution').then((r) => r.execution),

  /* Payments & invoices */
  payments: (status) => paymentsApi.list(status ? { status } : { limit: 100 }),
  payment: (paymentId) => paymentsApi.get(paymentId),
  createOrder: (body) => paymentsApi.createOrder(body),
  verifyPayment: (payload) => paymentsApi.verify(payload),
  downloadInvoicePdf,

  /* Billing ledger (subscription invoices) */
  billingLedger: (status) =>
    api('/billing/ledger' + (status ? '?status=' + encodeURIComponent(status) : '')).then((r) => ({
      entries: r.entries || [],
      summary: r.summary || null,
    })),

  /* Company profile */
  company: () => api('/companies/current').then((r) => r.company),
  saveCompany: (body) => api('/companies/current', { method: 'PATCH', body }),

  /* Escalations (client-side) via the existing phase3 contracts */
  notifications: () => api('/notifications').then((r) => r.notifications || []),
};
