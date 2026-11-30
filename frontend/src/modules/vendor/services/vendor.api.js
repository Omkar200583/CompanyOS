import { api } from '../../../api.js';
import { roleServices } from '../../../services/roles.service.js';

/**
 * VENDOR application API layer. Reads/writes go through the documented
 * /vendor/* contracts reused from roles.service.js. Invoice submission and
 * document upload keep their interfaces ready against POST /vendor/invoices
 * and POST /vendor/documents — when the backend has not deployed those
 * routes yet the UI surfaces the backend's real error and records nothing.
 */
export const vendorApi = {
  register: (body) => roleServices.registerVendor(body),
  profile: () => roleServices.vendorProfile(),
  updateProfile: (body) => roleServices.updateVendorProfile(body),
  agreements: () => roleServices.vendorAgreements(),
  assignments: () => roleServices.vendorAssignedWork(),
  assignment: (id) => api('/vendor/assignments/' + encodeURIComponent(id)).then((r) => r.assignment || r),
  requests: () => roleServices.vendorRequests(),
  deliverables: () => roleServices.vendorDeliverables(),
  submitDeliverable: (workOrderId, body) =>
    api('/vendor/assignments/' + encodeURIComponent(workOrderId) + '/deliverable', { method: 'POST', body }),
  payments: () => roleServices.vendorPayments(),
  /** Documented backend dependency — interface ready, honest 404 until deployed. */
  submitInvoice: (body) => api('/vendor/invoices', { method: 'POST', body }),
  uploadDocument: (formData) => api('/vendor/documents', { method: 'POST', form: formData }),
  documents: () => roleServices.documents(),
};
