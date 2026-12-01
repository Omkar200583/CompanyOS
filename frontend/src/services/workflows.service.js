import { api } from '../api.js';

export const workflowsService = {
  getControlCenter: () => api('/workflows/control-center'),
  getFirmOverview: () => api('/firm-ops/overview'),
  createWorkItem: (payload) => api('/firm-ops/work-items', { method: 'POST', body: payload }),
  approveWorkItem: (id, decision = 'APPROVED') =>
    api(`/firm-ops/work-items/${id}/approve`, { method: 'PATCH', body: { decision } }),
};
