import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import { adminApi } from '../services/admin.api.js';
import { useCollection } from '../../../shared/hooks/useCollection.js';

/**
 * ADMIN application data hooks. The dashboard aggregates through the store's
 * existing refreshers; individual admin pages load through adminApi.
 */

/** Full admin workspace refresh — reuses the store's live loaders. */
export function useAdminBootstrap() {
  const { actions } = useStore();
  useEffect(() => {
    actions.loadClientPortalData();
    actions.loadBillingLedger();
    actions.loadNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useUsers() {
  return useCollection(adminApi.users, { pick: 'users' });
}

export function useAdminClients() {
  return useCollection(adminApi.clients, { pick: 'clients' });
}

export function useAuditLogs() {
  return useCollection(adminApi.auditLogs, { pick: 'logs' });
}

export function useCatalog() {
  return useCollection(adminApi.catalog, { pick: 'services' });
}

export function useDepartmentCases(department) {
  const loader = useCallback(() => adminApi.departmentsCases(department), [department]);
  return useCollection(loader, { pick: 'cases', deps: [department] });
}

export function useApprovals() {
  const col = useCollection(adminApi.approvals, { pick: 'approvals' });
  const [busyId, setBusyId] = useState(null);

  const decide = useCallback(
    async (approvalId, decision, comment) => {
      setBusyId(approvalId);
      try {
        await adminApi.decideApproval(approvalId, decision, comment);
        await col.reload();
        return true;
      } finally {
        setBusyId(null);
      }
    },
    [col],
  );

  return { ...col, decide, busyId };
}

export function useExecutions() {
  return useCollection(adminApi.executions, { pick: 'executions' });
}

/** Payments list + refund action, refreshed from the backend's verified records. */
export function useAdminPayments(status) {
  const loader = useCallback(() => adminApi.payments(status), [status]);
  const col = useCollection(loader, { deps: [status] });

  const refund = useCallback(
    async (paymentId, reason) => {
      await adminApi.refundPayment(paymentId, reason);
      await col.reload();
    },
    [col],
  );

  return { ...col, refund };
}

export function useBillingLedger(status) {
  const loader = useCallback(() => adminApi.billingLedger(status), [status]);
  return useCollection(loader, { deps: [status] });
}

export function useEscalations(status) {
  const loader = useCallback(() => adminApi.escalations(status), [status]);
  const col = useCollection(loader, { deps: [status] });

  const resolve = useCallback(
    async (id, notes) => {
      await adminApi.resolveEscalation(id, notes);
      await col.reload();
    },
    [col],
  );

  return { ...col, resolve };
}

const ACCESS_CHANGED = 'companyos-access-changed';

/** Tell every pending-request counter that a request was approved or rejected. */
export function notifyAccessChanged() {
  globalThis.dispatchEvent(new CustomEvent(ACCESS_CHANGED));
}

/**
 * Number of access requests awaiting an admin decision. Re-checked on every
 * `refreshKey` change, every 30 seconds, when the tab regains focus and right
 * after a decision. A failed check keeps the last known number.
 */
export function usePendingAccessCount(refreshKey) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => {
      adminApi
        .listUsers('status=pending&limit=1')
        .then((r) => { if (alive) setCount(Number(r?.total) || 0); })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 30000);
    globalThis.addEventListener('focus', load);
    globalThis.addEventListener(ACCESS_CHANGED, load);
    return () => {
      alive = false;
      clearInterval(timer);
      globalThis.removeEventListener('focus', load);
      globalThis.removeEventListener(ACCESS_CHANGED, load);
    };
  }, [refreshKey]);
  return count;
}

/** Company profile save (PATCH /companies/current). */
export function useCompanySettings() {
  const { state, actions } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const save = useCallback(
    async (body) => {
      setSaving(true);
      setError('');
      setSaved(false);
      try {
        await adminApi.saveCompany(body);
        setSaved(true);
        actions.toast('Company settings saved');
        return true;
      } catch (e) {
        setError(e.message || 'Save failed');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [actions],
  );

  return { company: state.company, save, saving, error, saved };
}
