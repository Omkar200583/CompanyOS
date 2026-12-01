import { api } from '../api.js';

export const taxService = {
  listFilings: () => api('/tax/filings'),
  computeLiability: (payload) => api('/tax/compute', { method: 'POST', body: payload }),
  createFilingPrep: (payload) => api('/tax/filings', { method: 'POST', body: payload }),
  authorizeFiling: (id, notes = '') =>
    api(`/tax/filings/${id}/authorize`, {
      method: 'POST',
      body: { notes, authorizedByProfessional: true },
    }),
  listCases: () => api('/departments/TAX/cases'),
};
