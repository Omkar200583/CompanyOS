import React from 'react';
import { Link } from 'react-router-dom';
import { money0, fmtD } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useSubscriptions } from '../hooks/useCustomerOps.js';

/** CUSTOMER → Orders: purchased service plans and their billing status. */
export default function CustomerOrdersPage() {
  const { items: subs, error, loading, reload } = useSubscriptions();
  const { state } = useStore();
  const ledger = state.billingLedger || [];
  const bySub = ledger.reduce((acc, e) => {
    const k = e.subscriptionId || e.serviceId;
    (acc[k] = acc[k] || []).push(e);
    return acc;
  }, {});

  return (
    <Page
      title="My Orders"
      subtitle="Every service plan you've purchased, with its live billing status. Purchases are completed through Razorpay checkout and verified by the backend."
      actions={<Link className="btn primary" to="/user/services">Buy another service</Link>}
    >
      <Section title="Purchased plans" sub={`${subs.length} order(s) · live /subscriptions`}>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !subs.length ? (
          <Empty>Loading orders…</Empty>
        ) : subs.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Service</th><th>Status</th><th>Started</th><th className="num">Billed so far</th></tr></thead>
              <tbody>
                {subs.map((s) => {
                  const entries = bySub[s.subscriptionId || s.serviceId] || [];
                  const billed = entries.reduce((t, e) => t + (e.amountRupees || 0), 0);
                  return (
                    <tr key={s.id}>
                      <td><span className="cellmain">{s.serviceName || s.serviceId}</span></td>
                      <td><StatusBadge value={s.status} /></td>
                      <td>{fmtD(s.createdAt || s.startDate)}</td>
                      <td className="num">{money0(billed)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>No orders yet — browse the Service Catalog to purchase your first plan.</Empty>}
      </Section>

      <Section title="Billing history for these orders" sub="from the billing ledger">
        {ledger.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Period</th><th>Service</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>
                {ledger.slice(0, 20).map((e) => (
                  <tr key={e.id}>
                    <td>{e.periodLabel || e.period || '—'}</td>
                    <td>{e.serviceName || e.serviceId || '—'}</td>
                    <td className="num">{money0(e.amountRupees)}</td>
                    <td><StatusBadge value={e.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No billing entries yet.</Empty>}
      </Section>
    </Page>
  );
}
