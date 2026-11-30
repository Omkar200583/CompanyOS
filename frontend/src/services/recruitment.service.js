import { api } from '../api.js';

export const recruitmentService = {
  getPipeline: () => api('/recruitment/pipeline'),
  addCandidate: (payload) => api('/recruitment/candidates', { method: 'POST', body: payload }),
  submitCandidateDecision: (id, decision, notes = '') =>
    api(`/recruitment/candidates/${id}/decision`, {
      method: 'POST',
      body: { decision, notes, humanReviewed: true },
    }),
  listOpenings: () => api('/departments/RECRUITMENT/cases'),
};
