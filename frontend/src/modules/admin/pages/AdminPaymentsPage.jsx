import React, { useState } from 'react';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';
import { useAdminPayments } from '../hooks/useAdminOps.js';
import { PaymentsHistoryView } from '../../../components/payments/PaymentComponents.jsx';
import { money0 } from '../../../format.js';

/**
 * Admin → Payments: company-wide Razorpay payments (backend-verified records
 * only) with refund action. Success states come exclusively from the
 * backend's signature verification — never from the browser callback.
 */
export default function AdminPaymentsPage() {
  const { actions } = useStore();
  const [status, setStatus] = useState('');
  const { items: payments, error, loading, reload, refund } = useAdminPayments(status || undefined);
  const verifiedTotal = payments
    .filter((p) => p.status === 'verified' || p.status === 'paid')
    .reduce((t, p) => t + (p.amountPaise || 0) / 100, 0);

  async function doRefund(p) {
    const reason = window.prompt('Refund reason (recorded with the refund request):');
    if (reason == null) return;
    try {
      await refund(p.id || p.paymentId, reason);
      actions.toast('Refund request submitted to the backend');
    } catch (e) {
      actions.toast(e.message || 'Refund failed');
    }
  }

  return (
    <Page
      title="Payments"
      subtitle="All Razorpay payment records for the tenant, as returned by GET /payments after server-side signature verification. Includes refund handling."
    >
      <Section title="Verified revenue" sub="sum of backend-verified payments">
        {error ? (
          <div className="err-box show">⚠ {error} — the /payments module is a documented backend dependency; until deployed this shows the real error.</div>
        ) : payments.length ? (
          <div className="co-kpis">
            <div className="co-kpi"><b>{money0(verifiedTotal)}</b><small>Verified collected</small></div>
            <div className="co-kpi"><b>{payments.length}</b><small>Payment records</small></div>
          </div>
        ) : loading ? (
          <Empty>Loading payments…</Empty>
        ) : <Empty>No payments recorded yet.</Empty>}
      </Section>

      <PaymentsHistoryView
        history={{ payments, error, loading }}
        onRefresh={(s) => {
          setStatus(s || '');
          reload();
        }}
        onRefund={doRefund}
      />
    </Page>
  );
}
