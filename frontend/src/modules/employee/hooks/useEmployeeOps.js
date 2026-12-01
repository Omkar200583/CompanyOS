import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import { useCollection } from '../../../shared/hooks/useCollection.js';
import { employeeApi } from '../services/employee.api.js';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** Loads the notification feed and the employee-authorized service requests once per application mount. */
export function useEmployeeBootstrap() {
  const { actions } = useStore();
  useEffect(() => {
    actions.loadNotifications();
    actions.loadServiceRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useEmployeeQueue(status = 'AWAITING_EXPERT') {
  const loader = useCallback(() => employeeApi.queue(status), [status]);
  return useCollection(loader, { pick: 'items', deps: [status] });
}

/** Expert decision submit with per-request busy state. */
export function useExpertDecision() {
  const { actions } = useStore();
  const [busyId, setBusyId] = useState(null);

  const submit = useCallback(
    async (serviceRequestId, body) => {
      setBusyId(serviceRequestId);
      try {
        const r = await employeeApi.submitDecision(serviceRequestId, body);
        actions.toast('Decision submitted to the workflow');
        return r;
      } catch (e) {
        actions.toast(e.message || 'Decision failed');
        throw e;
      } finally {
        setBusyId(null);
      }
    },
    [actions],
  );

  return { submit, busyId };
}

/** Performance stats computed from real request data (no mock numbers). */
export function usePerformanceStats(requests) {
  const list = requests || [];
  const completed = list.filter((r) => r.processingStatus === 'COMPLETED');
  const now = Date.now();
  const withSla = list.filter((r) => r.slaDueAt);
  const onTime = withSla.filter(
    (r) => r.processingStatus === 'COMPLETED' && new Date(r.slaDueAt).getTime() >= now,
  );
  const overdue = withSla.filter(
    (r) => isOpenStatus(r.processingStatus) && new Date(r.slaDueAt).getTime() < now,
  );
  return {
    total: list.length,
    completed: completed.length,
    onTime: onTime.length,
    overdue: overdue.length,
    completionRate: list.length ? Math.round((completed.length / list.length) * 100) : 0,
  };
}
