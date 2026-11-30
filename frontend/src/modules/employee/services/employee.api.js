import { api } from '../../../api.js';
import { roleServices } from '../../../services/roles.service.js';
import { departmentsApi } from '../../../services/departments.service.js';

/**
 * EMPLOYEE application API layer. Uses the same central api client and the
 * existing role services (workbench queue, expert decisions, departments).
 * No invented endpoints; unavailable routes surface their real errors.
 */
export const employeeApi = {
  queue: (status = 'AWAITING_EXPERT') => roleServices.employeeQueue(status),
  requests: () => roleServices.employeeRequests(),
  cases: (department) => departmentsApi.listCases(department),
  catalog: () => api('/services/catalog').then((r) => r.services || []),
  clients: () => api('/clients').then((r) => r.clients || []),
  documents: () => roleServices.documents(),
  submitDecision: (serviceRequestId, body) => roleServices.submitExpertDecision(serviceRequestId, body),
};
