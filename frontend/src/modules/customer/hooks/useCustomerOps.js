import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../../../store.jsx';
import { useCollection } from '../../../shared/hooks/useCollection.js';
import { customerApi } from '../services/customer.api.js';

/** Loads the client-portal dataset + notifications once per application mount. */
export function useCustomerBootstrap() {
  const { actions } = useStore();
  useEffect(() => {
    actions.loadClientPortalData();
    actions.loadBillingLedger();
    actions.loadNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function useCatalog() {
  return useCollection(customerApi.catalog, { pick: 'services' });
}

export function useServiceRequests() {
  return useCollection(customerApi.requests, { pick: 'serviceRequests' });
}

export function useSubscriptions() {
  return useCollection(customerApi.subscriptions, { pick: 'subscriptions' });
}

/** Single service request detail: record + live status + deliverable. */
export function useServiceRequestDetail(requestId) {
  const { state } = useStore();
  const [record, setRecord] = useState(null);
  const [status, setStatus] = useState(null);
  const [deliverable, setDeliverable] = useState(null);
  const [execution, setExecution] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    (async () => {
      const fromList = (state.serviceRequests || []).find((r) => r.id === requestId);
      if (alive) setRecord(fromList || null);
      const jobs = [
        // Full response: processingStatus (raw), status (display), stages, retryCount…
        customerApi.requestStatus(requestId).then((r) => alive && setStatus(r)).catch(() => {}),
        customerApi.requestDeliverable(requestId).then((d) => alive && setDeliverable(d || null)).catch(() => {}),
        // A2: live AI service-workflow progress (steps, decisions, deliverables).
        customerApi.requestExecution(requestId).then((e) => alive && setExecution(e || null)).catch(() => {}),
        // Deep link / hard refresh: the store list may not be loaded yet —
        // fetch the request itself so the detail page never shows a false
        // "not in your account" state for an owned request.
        ...(fromList
          ? []
          : [
              customerApi
                .request(requestId)
                .then((r) => r?.serviceRequest && alive && setRecord(r.serviceRequest))
                .catch(() => {}),
            ]),
      ];
      await Promise.allSettled(jobs);
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, reloadTick]);

  return { record, status, deliverable, execution, error, loading, reload };
}

export function useCustomerPayments(status) {
  const loader = useCallback(() => customerApi.payments(status), [status]);
  return useCollection(loader, { deps: [status] });
}

export function usePaymentDetail(paymentId) {
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!paymentId);

  useEffect(() => {
    let alive = true;
    if (!paymentId) {
      setPayment(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    customerApi
      .payment(paymentId)
      .then((p) => alive && setPayment(p || null))
      .catch((e) => alive && setError(e.message || 'Payment unavailable'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [paymentId]);

  return { payment, error, loading };
}

/** Company profile editor for CLIENT_ADMIN users (PATCH /companies/current). */
export function useBusinessProfile() {
  const { state, actions } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = useCallback(
    async (body) => {
      setSaving(true);
      setError('');
      try {
        await customerApi.saveCompany(body);
        actions.toast('Business profile saved');
        return true;
      } catch (e) {
        setError(e.message || 'Save failed — profile updates may be restricted to the client administrator.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [actions],
  );

  return { company: state.company, user: state.user, save, saving, error };
}
