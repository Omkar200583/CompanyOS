import React from 'react';
import { fmtDT, money0 } from '../../../format.js';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Payments & history: payment records for your invoices. */
export default function VendorPaymentsPage() {
  const { payments, errors } = useVendorAccount();
  const items = payments.items || [];
  const paid = items.filter((p) => (p.status || '').toLowerCase() === 'paid');
  const pending = items.filter((p) => (p.status || 'pending').toLowerCase() !== 'paid');

  return (
    <Page
      title="Payments"
      subtitle="Payment records for your invoices — amounts, references and status, exactly as the firm's finance module recorded them."
      actions={<button className="btn ghost" onClick={() => payments.reload()}>Refresh</button>}
    >
      <Section title="Payment overview" sub={`${items.length} record(s) · live /vendor/payments`}>
        {errors.payments && <div className="err-box show">⚠ {errors.payments}</div>}
        {payments.loading && !items.length ? (
          <Empty>Loading payments…</Empty>
        ) : items.length ? (
          <>
            <div className="co-kpis">
              <div className="co-kpi"><b>{money0(paid.reduce((t, p) => t + (p.amountPaise || (p.amountRupees || 0) * 100) / 100, 0))}</b><small>Paid to date</small></div>
              <div className="co-kpi"><b>{pending.length}</b><small>Awaiting payment</small></div>
              <div className="co-kpi"><b>{items.length}</b><small>Total records</small></div>
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>Date</th><th>Reference</th><th className="num">Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {items.map((p, i) => (
                    <tr key={p.id || p._id || i}>
                      <td>{(p.paidAt || p.createdAt || '').slice(0, 10) || '—'}</td>
                      <td><code>{p.invoiceNumber || p.reference || p.id || '—'}</code></td>
                      <td className="num">{money0((p.amountPaise || (p.amountRupees || 0) * 100) / 100)}</td>
                      <td><StatusBadge value={p.status || 'pending'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : <Empty>No payments recorded yet{errors.payments ? '' : ' — submitted invoices appear here once processed'}.</Empty>}
      </Section>
    </Page>
  );
}
