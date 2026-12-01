import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import { useCollection } from '../../../shared/hooks/useCollection.js';
import { managerApi } from '../services/manager.api.js';

/** Manager application bootstrap: notifications + team + live requests. */
export function useManagerBootstrap() {
  const { actions } = useStore();
  useEffect(() => {
    actions.loadNotifications();
    actions.loadServiceRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useTeam() {
  return useCollection(managerApi.team, { pick: 'users' });
}

export function useWorkQueue(status) {
  const loader = useCallback(() => managerApi.queue(status || 'AWAITING_EXPERT'), [status]);
  return useCollection(loader, { pick: 'items', deps: [status] });
}

export function useManagerRequests() {
  return useCollection(managerApi.requests, { pick: 'serviceRequests' });
}

export function useDepartmentCases(department) {
  const loader = useCallback(() => managerApi.cases(department), [department]);
  return useCollection(loader, { pick: 'cases', deps: [department] });
}

export function useManagerApprovals() {
  const col = useCollection(managerApi.approvals, { pick: 'approvals' });
  const [busyId, setBusyId] = useState(null);

  const decide = useCallback(
    async (approvalId, decision, comment) => {
      setBusyId(approvalId);
      try {
        await managerApi.decideApproval(approvalId, decision, comment);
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

export function useSla() {
  const [sla, setSla] = useState(null);
  const [policies, setPolicies] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([managerApi.slaCompliance(), managerApi.slaPolicies()]);
    if (results[0].status === 'fulfilled') setSla(results[0].value);
    else setError(results[0].reason?.message || 'SLA compliance unavailable');
    if (results[1].status === 'fulfilled') setPolicies(results[1].value);
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { sla, policies, error, loading, reload };
}

export function useEscalations(status) {
  const loader = useCallback(() => managerApi.escalations(status), [status]);
  const col = useCollection(loader, { deps: [status] });

  const resolve = useCallback(
    async (id, notes) => {
      await managerApi.resolveEscalation(id, notes);
      await col.reload();
    },
    [col],
  );

  return { ...col, resolve };
}
