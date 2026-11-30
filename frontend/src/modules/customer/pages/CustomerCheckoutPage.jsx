import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import IC from '../../../components.jsx';
import { money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';
import { useRazorpayCheckout } from '../../../hooks/usePayments.js';
import { usePaymentsHistory } from '../../../hooks/usePayments.js';
import { CheckoutPanel } from '../../../components/payments/PaymentComponents.jsx';
import { useCatalog } from '../hooks/useCustomerOps.js';

/**
 * CUSTOMER → Checkout: the Razorpay payment experience. Order is created by
 * the backend, the customer pays via Razorpay Checkout SDK (public key only),
 * and success is shown exclusively after the backend verifies the signature.
 */
export default function CustomerCheckoutPage() {
  const { state, actions } = useStore();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { items: services, loading } = useCatalog();
  const payHistory = usePaymentsHistory();
  const [selectedId, setSelectedId] = useState(params.get('service') || '');
  const catalog = state.serviceCatalog.length ? state.serviceCatalog : services;
  const selected = useMemo(() => catalog.find((s) => s.id === selectedId) || null, [catalog, selectedId]);

  useEffect(() => {
    payHistory.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkoutCtl = useRazorpayCheckout({
    onSuccess: (data) => {
      // The backend completes the purchase lifecycle: a verified payment for
      // a catalog service activates (or extends) the plan for that service.
      if (data?.subscriptionActivated) {
        actions.toast('Payment verified — your plan is active. You can create service requests now.');
      } else {
        actions.toast('Payment verified — the invoice is available in Payments.');
      }
      payHistory.reload();
      setTimeout(() => navigate('/user/payments'), 1200);
    },
    onFail: (d) => actions.toast((d && d.message) || 'Payment was not completed.'),
  });

  return (
    <Page
      title="Checkout"
      subtitle="Select the service to purchase. The payment order is created by the backend (which holds the Razorpay secret) and the result is verified server-side before anything is marked successful."
    >
      <Section title="Select a service" sub="live catalog pricing">
        {loading && !catalog.length ? (
          <Empty>Loading catalog…</Empty>
        ) : catalog.length ? (
          <div className="co-toolbar">
            <select
              value={selectedId}
              aria-label="Service to purchase"
              onChange={(e) => setSelectedId(e.target.value)}
              style={{ minWidth: 320 }}
            >
              <option value="">Choose a service…</option>
              {catalog.filter((s) => s.monthlyPricePaise).map((s) => (
                <option key={s.id} value={s.id}>{s.name} — {money0(s.monthlyPricePaise / 100)}/mo</option>
              ))}
            </select>
            <Link className="btn ghost sm" to="/user/services">Browse catalog</Link>
          </div>
        ) : <Empty>Catalog unavailable — nothing can be purchased right now.</Empty>}
      </Section>

      {selected ? (
        <CheckoutPanel
          service={selected}
          profile={{ name: state.user?.name, email: state.user?.email }}
          checkoutCtl={checkoutCtl}
          onPaid={() => payHistory.reload()}
        />
      ) : (
        <Section title="How payment works">
          <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
            <span><b>1.</b> The frontend asks the backend to create a Razorpay order for the exact service price.</span>
            <span><b>2.</b> Razorpay Checkout opens in the browser using the public key only (<code>VITE_RAZORPAY_KEY_ID</code>).</span>
            <span><b>3.</b> After payment, the signature is verified <b>on the backend</b> — the browser callback alone is never trusted.</span>
            <span><b>4.</b> Only backend-verified payments are displayed as successful, with invoice + transaction details.</span>
            <span className="cellsub">{IC.shield} The secret key never reaches the frontend; failed or unverified payments are never shown as success.</span>
          </div>
        </Section>
      )}
    </Page>
  );
}
