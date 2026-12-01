import React, { createContext, useContext, useReducer, useEffect, useRef, useCallback } from 'react';
import { api, setToken, setBaseUrl, getToken, getBaseUrl } from './api.js';
import { normalizeUser } from './shared/roleUtils.js';

const StoreCtx = createContext(null);

const initial = {
  booted: false,
  connected: null,
  needsCompany: false,
  user: null,
  company: null,
  users: [],
  invoices: [],
  approvals: [],
  executions: [],
  policies: [],
  audit: [],
  agentStatus: null,
  firmClients: [],
  serviceCatalog: [],
  clientSubscriptions: [],
  serviceRequests: [],
  workbenchQueue: [],
  notifications: [],
  unreadNotifications: 0,
  billingLedger: [],
  billingSummary: null,
  schedulerStatus: null,
  ui: { invQ: '', invF: 'all', selInvs: [], month: null, auditF: 'all', simInv: null, chat: [], theme: 'light' },
  toast: null,
};

function reducer(state, action) {
  switch (action.type) {
    case 'set':
      return { ...state, [action.k]: action.v };
    case 'ui':
      return { ...state, ui: { ...state.ui, ...action.v } };
    case 'reset':
      return { ...initial, booted: true, connected: false };
    default:
      return state;
  }
}

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const stateRef = useRef(state);
  stateRef.current = state;

  const toast = useCallback((msg) => {
    dispatch({ type: 'set', k: 'toast', v: { msg, at: Date.now() } });
  }, []);

  const refreshInvoices = useCallback(async () => {
    const r = await api('/invoices?limit=200');
    dispatch({ type: 'set', k: 'invoices', v: r.invoices || [] });
  }, []);
  const refreshApprovals = useCallback(async () => {
    const r = await api('/approvals?limit=200');
    dispatch({ type: 'set', k: 'approvals', v: r.approvals || [] });
  }, []);
  const refreshExecutions = useCallback(async () => {
    const r = await api('/agents/executions');
    dispatch({ type: 'set', k: 'executions', v: r.executions || [] });
  }, []);
  const loadAudit = useCallback(async () => {
    const r = await api('/audit-logs?limit=200');
    dispatch({ type: 'set', k: 'audit', v: r.logs || [] });
  }, []);
  const refreshCompany = useCallback(async () => {
    const r = await api('/companies/current');
    dispatch({ type: 'set', k: 'company', v: r.company });
  }, []);

  const refreshAll = useCallback(async () => {
    const role = stateRef.current.user && stateRef.current.user.role;
    const jobs = [
      refreshInvoices(),
      refreshApprovals(),
      refreshExecutions(),
      api('/agents/status').then((r) => dispatch({ type: 'set', k: 'agentStatus', v: r })).catch(() => {}),
      api('/policies').then((r) => dispatch({ type: 'set', k: 'policies', v: r.policies || [] })).catch(() => {}),
      refreshCompany().catch(() => {}),
      ['admin', 'manager'].includes(role) ? loadAudit().catch(() => {}) : Promise.resolve(),
      role === 'admin' ? api('/users').then((r) => dispatch({ type: 'set', k: 'users', v: r.users || [] })).catch(() => {}) : Promise.resolve(),
    ];
    await Promise.allSettled(jobs);
  }, [refreshInvoices, refreshApprovals, refreshExecutions, refreshCompany, loadAudit]);

  const enterWorkspace = useCallback(async () => {
    const me = await api('/auth/me');
    dispatch({ type: 'set', k: 'user', v: normalizeUser(me.user) });
    if (!me.user.companyId) {
      dispatch({ type: 'ui', v: { selInvs: [] } });
      dispatch({ type: 'set', k: 'connected', v: true });
      dispatch({ type: 'set', k: 'needsCompany', v: true });
      return;
    }
    dispatch({ type: 'set', k: 'needsCompany', v: false });
    await refreshAll();
    dispatch({ type: 'set', k: 'connected', v: true });
  }, [refreshAll]);

  useEffect(() => {
    let theme = 'light';
    try {
      theme = localStorage.getItem('companyos-theme') || 'light';
    } catch {}
    dispatch({ type: 'ui', v: { theme } });
    document.documentElement.dataset.theme = theme;
    (async () => {
      if (!getToken()) {
        dispatch({ type: 'set', k: 'booted', v: true });
        dispatch({ type: 'set', k: 'connected', v: false });
        return;
      }
      // Only a 401 means the session is invalid (api() clears the token then).
      // A rate limit or a backend restart must not sign the user out: retry,
      // and keep the token so a later refresh restores the session.
      for (let attempt = 0; ; attempt += 1) {
        try {
          await enterWorkspace();
          break;
        } catch (e) {
          const temporary = e.code === 'NETWORK' || e.status === 429 || e.status >= 500;
          if (temporary && attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
            continue;
          }
          if (!temporary) setToken(null);
          dispatch({ type: 'set', k: 'booted', v: true });
          dispatch({ type: 'set', k: 'connected', v: false });
          return;
        }
      }
      dispatch({ type: 'set', k: 'booted', v: true });
    })();
  }, [enterWorkspace]);

  const activeExec = state.executions.find((e) => ['queued', 'running'].includes(e.status));
  useEffect(() => {
    if (!activeExec) return;
    const id = activeExec.executionId;
    const t = setInterval(async () => {
      try {
        const r = await api('/agents/executions/' + encodeURIComponent(id));
        const cur = stateRef.current.executions;
        const i = cur.findIndex((x) => x.executionId === id);
        const next = [...cur];
        if (i >= 0) next[i] = r.execution;
        else next.unshift(r.execution);
        dispatch({ type: 'set', k: 'executions', v: next });
      } catch {}
      await Promise.allSettled([refreshInvoices(), refreshApprovals()]);
    }, 4000);
    return () => clearInterval(t);
  }, [activeExec && activeExec.executionId, activeExec && activeExec.status, refreshInvoices, refreshApprovals]);

  const actions = {
    toast,
    setUi: (v) => dispatch({ type: 'ui', v }),
    setTheme(t) {
      document.documentElement.dataset.theme = t;
      try {
        localStorage.setItem('companyos-theme', t);
      } catch {}
      dispatch({ type: 'ui', v: { theme: t } });
    },
    async login(email, password) {
      const r = await api('/auth/login', { method: 'POST', body: { email, password } });
      setToken(r.token);
      dispatch({ type: 'set', k: 'user', v: normalizeUser(r.user) });
      if (!r.user.companyId) {
        dispatch({ type: 'set', k: 'connected', v: true });
        dispatch({ type: 'set', k: 'needsCompany', v: true });
        return r;
      }
      await enterWorkspace();
      return r;
    },
    async register(name, email, password) {
      const r = await api('/auth/register', { method: 'POST', body: { name, email, password } });
      setToken(r.token);
      dispatch({ type: 'set', k: 'user', v: normalizeUser(r.user) });
      dispatch({ type: 'set', k: 'connected', v: true });
      dispatch({ type: 'set', k: 'needsCompany', v: true });
      return r;
    },
    async createCompany(body) {
      const r = await api('/companies', { method: 'POST', body });
      const newCompanyId = r.company?.id ?? r.company?._id ?? null;
      dispatch({ type: 'set', k: 'company', v: r.company });
      if (stateRef.current.user && newCompanyId) {
        dispatch({ type: 'set', k: 'user', v: { ...stateRef.current.user, companyId: String(newCompanyId) } });
      }
      dispatch({ type: 'set', k: 'needsCompany', v: false });
      await refreshAll();
      return r;
    },
    async logout() {
      try {
        await api('/auth/logout', { method: 'POST' });
      } catch {}
      setToken(null);
      dispatch({ type: 'reset' });
    },
    async uploadFiles(files) {
      const fd = new FormData();
      files.forEach((f) => fd.append('invoices', f, f.name));
      const r = await api('/invoices/upload', { method: 'POST', form: fd });
      dispatch({ type: 'ui', v: { selInvs: [...new Set([...stateRef.current.ui.selInvs, ...r.invoices.map((i) => i.id)])] } });
      await refreshInvoices();
      return r;
    },
    async processInvoices(ids) {
      const r = await api('/invoices/process', { method: 'POST', body: { invoiceIds: ids } });
      dispatch({ type: 'ui', v: { selInvs: [] } });
      await Promise.allSettled([refreshInvoices(), refreshExecutions()]);
      return r;
    },
    async resumeReview(execId, action) {
      await api('/agents/executions/' + encodeURIComponent(execId) + '/resume', {
        method: 'POST',
        body: { type: 'human_review', action },
      });
      await Promise.allSettled([refreshExecutions(), refreshInvoices(), refreshApprovals()]);
    },
    async decideApproval(apId, decision, comment) {
      const path = decision === 'approved' ? 'approve' : 'reject';
      const r = await api('/approvals/' + encodeURIComponent(apId) + '/' + path, {
        method: 'POST',
        body: { comment: comment || undefined },
      });
      await Promise.allSettled([refreshApprovals(), refreshInvoices(), refreshExecutions()]);
      return r;
    },
    async patchInvoice(id, patch) {
      await api('/invoices/' + encodeURIComponent(id), { method: 'PATCH', body: patch });
      await refreshInvoices();
    },
    async deleteInvoice(id) {
      await api('/invoices/' + encodeURIComponent(id), { method: 'DELETE' });
      await refreshInvoices();
    },
    async loadExecution(id) {
      const r = await api('/agents/executions/' + encodeURIComponent(id));
      const cur = stateRef.current.executions;
      const i = cur.findIndex((x) => x.executionId === id);
      const next = [...cur];
      if (i >= 0) next[i] = r.execution;
      else next.unshift(r.execution);
      dispatch({ type: 'set', k: 'executions', v: next });
      return r.execution;
    },
    async createPolicy(body) {
      await api('/policies', { method: 'POST', body });
      await Promise.allSettled([
        api('/policies').then((r) => dispatch({ type: 'set', k: 'policies', v: r.policies || [] })),
        refreshCompany(),
      ]);
    },
    async createUser(body) {
      await api('/users', { method: 'POST', body });
      await api('/users').then((r) => dispatch({ type: 'set', k: 'users', v: r.users || [] }));
    },
    async updateUser(id, patch) {
      await api('/users/' + encodeURIComponent(id), { method: 'PATCH', body: patch });
      await api('/users').then((r) => dispatch({ type: 'set', k: 'users', v: r.users || [] }));
    },
    async saveCompany(body) {
      await api('/companies/current', { method: 'PATCH', body });
      await refreshCompany();
    },
    async exportCsv(month) {
      const query = month ? `?format=csv&month=${encodeURIComponent(month)}` : '?format=csv';
      const text = await api(`/reports/export${query}`, { raw: true });
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `companyos-invoices${month ? `-${month}` : ''}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    async complianceReport(month) {
      const r = await api('/reports/compliance' + (month ? '?month=' + encodeURIComponent(month) : ''));
      return r.report && r.report.content;
    },
    /** Loads only the role-authorized service requests (employee / manager dashboards). */
    async loadServiceRequests() {
      try {
        const r = await api('/service-requests');
        dispatch({ type: 'set', k: 'serviceRequests', v: r.serviceRequests || [] });
      } catch {
        // Dashboards render honest empty state; the request error is surfaced by api().
      }
    },
    async loadClientPortalData() {
      const [cat, subs, reqs, cls] = await Promise.allSettled([
        api('/services/catalog'),
        api('/subscriptions'),
        api('/service-requests'),
        api('/clients'),
      ]);
      if (cat.status === 'fulfilled') dispatch({ type: 'set', k: 'serviceCatalog', v: cat.value.services || [] });
      if (subs.status === 'fulfilled') dispatch({ type: 'set', k: 'clientSubscriptions', v: subs.value.subscriptions || [] });
      if (reqs.status === 'fulfilled') dispatch({ type: 'set', k: 'serviceRequests', v: reqs.value.serviceRequests || [] });
      if (cls.status === 'fulfilled') dispatch({ type: 'set', k: 'firmClients', v: cls.value.clients || [] });
    },
    async onboardClient(body) {
      const r = await api('/clients/onboard', { method: 'POST', body });
      await actions.loadClientPortalData();
      return r;
    },
    async subscribeService(body) {
      const r = await api('/subscriptions', { method: 'POST', body });
      await actions.loadClientPortalData();
      return r;
    },
    async createServiceRequest(body) {
      const r = await api('/service-requests', { method: 'POST', body });
      await actions.loadClientPortalData();
      return r;
    },
    async uploadServiceRequestDocs(requestId, files, documentType) {
      const fd = new FormData();
      files.forEach((f) => fd.append('documents', f, f.name));
      if (documentType) fd.append('documentType', documentType);
      const r = await api('/service-requests/' + encodeURIComponent(requestId) + '/documents', { method: 'POST', form: fd });
      await actions.loadClientPortalData();
      return r;
    },
    async submitServiceRequest(requestId) {
      const r = await api('/service-requests/' + encodeURIComponent(requestId) + '/submit', { method: 'POST' });
      await actions.loadClientPortalData();
      return r;
    },
    async cancelServiceRequest(requestId, reason) {
      const r = await api('/service-requests/' + encodeURIComponent(requestId) + '/cancel', { method: 'POST', body: { reason } });
      await actions.loadClientPortalData();
      return r;
    },
    async decideServiceRequest(requestId, decisionId, body) {
      const r = await api(
        '/service-requests/' + encodeURIComponent(requestId) + '/decisions/' + encodeURIComponent(decisionId),
        { method: 'POST', body },
      );
      await actions.loadServiceRequests();
      return r;
    },
    async getServiceRequestStatus(requestId) {
      return api('/service-requests/' + encodeURIComponent(requestId) + '/status');
    },
    async loadWorkbenchQueue(status = 'AWAITING_EXPERT') {
      const r = await api('/workbench/queue?status=' + encodeURIComponent(status));
      dispatch({ type: 'set', k: 'workbenchQueue', v: r.items || [] });
      return r.items || [];
    },
    async submitExpertDecision(serviceRequestId, body) {
      const r = await api('/workbench/deliverables/' + encodeURIComponent(serviceRequestId) + '/decision', {
        method: 'POST',
        body,
      });
      await actions.loadNotifications();
      return r;
    },
    async loadNotifications() {
      const r = await api('/notifications');
      dispatch({ type: 'set', k: 'notifications', v: r.notifications || [] });
      dispatch({ type: 'set', k: 'unreadNotifications', v: r.unreadCount || 0 });
      return r;
    },
    async runNotificationScan(warningMinutes = 240) {
      const r = await api('/notifications/scan', { method: 'POST', body: { warningMinutes } });
      await actions.loadNotifications();
      return r;
    },
    async markNotificationRead(id) {
      await api('/notifications/' + encodeURIComponent(id) + '/read', { method: 'POST' });
      await actions.loadNotifications();
    },
    async markAllNotificationsRead() {
      await api('/notifications/read-all', { method: 'POST' });
      await actions.loadNotifications();
    },
    async downloadBillingLedgerCsv(status) {
      const base = state.baseUrl || '/api';
      const headers = {};
      if (state.token) headers.Authorization = 'Bearer ' + state.token;
      const q = status ? '?status=' + encodeURIComponent(status) : '';
      const resp = await fetch(base + '/billing/ledger/export.csv' + q, { headers });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData?.error?.message || errData?.error || ('CSV export failed (' + resp.status + ')'));
      }
      const csvText = await resp.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'subscription-billing-ledger.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
    async loadBillingLedger(status) {
      const q = status ? '?status=' + encodeURIComponent(status) : '';
      const r = await api('/billing/ledger' + q);
      dispatch({ type: 'set', k: 'billingLedger', v: r.entries || [] });
      dispatch({ type: 'set', k: 'billingSummary', v: r.summary || null });
      return r;
    },
    async markBillingInvoicePaid(entryId, opts = {}) {
      const body = {};
      if (opts.razorpay_order_id) {
        body.razorpay_order_id = opts.razorpay_order_id;
        body.razorpay_payment_id = opts.razorpay_payment_id;
        body.razorpay_signature = opts.razorpay_signature;
      }
      if (opts.reason) body.reason = opts.reason;
      const r = await api('/billing/ledger/' + encodeURIComponent(entryId) + '/pay', { method: 'POST', body });
      await actions.loadBillingLedger();
      return r;
    },
    async loadSchedulerStatus() {
      const r = await api('/scheduler/status');
      dispatch({ type: 'set', k: 'schedulerStatus', v: r.scheduler || null });
      return r.scheduler;
    },
    async runSchedulerTickNow() {
      const r = await api('/scheduler/run-once', { method: 'POST', body: {} });
      await Promise.all([actions.loadBillingLedger(), actions.loadNotifications(), actions.loadSchedulerStatus()]);
      return r;
    },
    async downloadDeliverablePdf(requestId) {
      const base = state.baseUrl || '/api';
      const headers = {};
      if (state.token) headers.Authorization = 'Bearer ' + state.token;
      const resp = await fetch(base + '/service-requests/' + encodeURIComponent(requestId) + '/deliverable/pdf', { headers });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData?.error?.message || errData?.error || ('PDF download failed (' + resp.status + ')'));
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'deliverable-' + requestId + '.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
    async getServiceRequestDeliverable(requestId) {
      const r = await api('/service-requests/' + encodeURIComponent(requestId) + '/deliverable');
      return r.deliverable;
    },
    changeBaseUrl(url) {
      setBaseUrl(url);
      dispatch({ type: 'set', k: 'booted', v: false });
      dispatch({ type: 'reset' });
    },
  };

  return (
    <StoreCtx.Provider
      value={{
        state,
        dispatch,
        actions,
        refreshAll,
        refreshInvoices,
        refreshExecutions,
        refreshApprovals,
        refreshCompany,
        loadAudit,
      }}
    >
      {children}
    </StoreCtx.Provider>
  );
}

export const useStore = () => useContext(StoreCtx);
export { getBaseUrl };








