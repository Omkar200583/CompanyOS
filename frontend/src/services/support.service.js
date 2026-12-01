import { api } from '../api.js';

export const supportService = {
  listTickets: () => api('/support/tickets'),
  createTicket: (payload) => api('/support/tickets', { method: 'POST', body: payload }),
  escalateTicket: (id, reason) =>
    api(`/support/tickets/${id}/escalate`, { method: 'POST', body: { reason } }),
  sendChat: (message, context = {}) =>
    api('/assistant/chat', { method: 'POST', body: { message, context } }),
};
