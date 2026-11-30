import { api } from '../api.js';

export const financeService = {
  getOverview: () => api('/finance/overview'),
  createEntry: (payload) => api('/finance/entries', { method: 'POST', body: payload }),
  getBookkeepingLedger: () => api('/bookkeeping/ledger'),
  postJournalEntry: (payload) => api('/bookkeeping/journal', { method: 'POST', body: payload }),
  getInvoices: () => api('/invoices?limit=200'),
  uploadInvoice: (form) => api('/invoices/upload', { method: 'POST', form }),
  getApprovals: () => api('/approvals?limit=200'),
  decideApproval: (id, decision, notes = '') =>
    api(`/approvals/${id}/${decision}`, { method: 'POST', body: { notes } }),
  getLedger: () => api('/billing/ledger'),
};
