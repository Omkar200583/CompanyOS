import { api } from '../api.js';

export const insuranceService = {
  listClaims: () => api('/insurance/claims'),
  registerClaim: (payload) => api('/insurance/claims', { method: 'POST', body: payload }),
  listDepartmentCases: () => api('/departments/INSURANCE/cases'),
};
