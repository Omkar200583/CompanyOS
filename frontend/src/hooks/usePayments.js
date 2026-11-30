import { useCallback, useEffect, useRef, useState } from 'react';
import { runCheckout } from '../services/payments.service.js';

/**
 * Razorpay checkout state machine.
 *
 * idle → creating (backend order) → checkout (SDK open) → verifying
 *      → verified  ✅ only state treated as success (backend signature check)
 *      → failed | cancelled | sdk-error
 *
 * `lastResult` holds the verified payment for the confirmation UI; history
 * is reloaded from `GET /payments` so only server-verified records appear.
 */
export function useRazorpayCheckout({ onSuccess, onFail } = {}) {
  const [state, setState] = useState('idle');
  const [detail, setDetail] = useState(null);
  const busy = useRef(false);

  const checkout = useCallback(
    async (purchase, profile) => {
      if (busy.current) return { state: 'busy' };
      busy.current = true;
      setState('creating');
      setDetail(null);
      const res = await runCheckout({
        purchase,
        profile,
        onState: (s, data) => {
          setState(s);
          if (s === 'verified') setDetail(data && data.payment);
        },
      });
      busy.current = false;
      if (res.state === 'verified' && onSuccess) onSuccess(res.data);
      if (['failed', 'sdk-error'].includes(res.state) && onFail) onFail(res.data);
      return res;
    },
    [onSuccess, onFail],
  );

  const reset = useCallback(() => {
    setState('idle');
    setDetail(null);
  }, []);

  return { state, detail, checkout, reset, isBusy: ['creating', 'checkout', 'verifying'].includes(state) };
}

/** Payments history loader with status filter; server data only. */
export function usePaymentsHistory() {
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (status) => {
    setLoading(true);
    setError('');
    try {
      const { paymentsApi } = await import('../services/payments.service.js');
      const list = await paymentsApi.list(status ? { status } : {});
      setPayments(list);
    } catch (e) {
      setError(e.message || 'Could not load payment history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return { payments, error, loading, reload: load };
}
