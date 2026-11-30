import React, { useState } from 'react';
import { useStore } from '../../../store.jsx';
import { money0 } from '../../../format.js';
import { Page, Section, Empty, StatusBadge, Toolbar } from '../../../shared/components/ui.jsx';
import { useCustomerBootstrap } from '../hooks/useCustomerOps.js';
import { runCheckout } from '../../../services/payments.service.js';

const LEDGER_STATUS = ['', 'PENDING', 'PAID', 'OVERDUE', 'CANCELLED'];
const OPEN_LEDGER = ['issued', 'PENDING', 'overdue', 'OVERDUE'];

/** CUSTOMER → Invoices: the client-side billing ledger with CSV export. */
export default function CustomerInvoicesPage() {
  const { state, actions } = useStore();
  const [status, setStatus] = useState('');
  const [payingId, setPayingId] = useState('');
  useCustomerBootstrap();
  const entries = (state.billingLedger || []).filter((e) => !status || e.status === status);
  const summary = state.billingSummary || {};

  function exportCsv() {
    actions.downloadBillingLedgerCsv(status || undefined).catch((e) => actions.toast(e.message || 'Export failed'));
  }

  /**
   * Settle a ledger invoice through the verified Razorpay checkout.
   * The backend marks the invoice paid only after server-side signature
   * verification — there is no unsigned "record payment" shortcut.
   */
  async function payInvoice(entry) {
    setPayingId(entry.id);
    try {
      const res = await runCheckout({
        purchase: {
          purpose: 'LEDGER_INVOICE',
          billingLedgerEntryId: entry.id,
          amountPaise: Math.round(Number(entry.totalAmountRupees ?? entry.amountRupees ?? 0) * 100),
          description: `Subscription invoice ${entry.invoiceNumber || entry.id}`,
        },
        profile: { name: state.user?.name, email: state.user?.email },
      });
      if (res.state === 'verified') {
        actions.toast('Payment verified — invoice settled');
        await actions.loadBillingLedger();
      } else if (res.state === 'cancelled') {
        actions.toast('Checkout cancelled — the invoice remains unpaid');
      } else {
        actions.toast((res.data && res.data.message) || 'Payment was not completed');
      }
    } catch (e) {
      actions.toast(e.message || 'Payment failed');
    } finally {
      setPayingId('');
    }
  }

  return (
    <Page
      title="Invoices"
      subtitle="Your subscription billing ledger — period, amount and payment status, exported straight from the backend."
      actions={<button className="btn ghost" onClick={exportCsv}>Export CSV</button>}
    >
      <div className="grid g-stats">
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.totalBilledRupees ?? 0)}</b><div className="cellsub">Total billed</div></div>
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.paidAmountRupees ?? 0)}</b><div className="cellsub">Paid</div></div>
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.outstandingAmountRupees ?? 0)}</b><div className="cellsub">Outstanding</div></div>
      </div>

      <Section
        title="Billing ledger"
        sub={`${entries.length} invoice(s) · live /billing/ledger`}
        right={
          <Toolbar>
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter invoices by status">
              {LEDGER_STATUS.map((s) => <option key={s} value={s}>{s || 'All statuses'}</option>)}
            </select>
          </Toolbar>
        }
      >
        {entries.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Period</th><th>Service</th><th className="num">Amount</th><th>Status</th><th>Due</th><th></th></tr></thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td><span className="cellmain">{e.periodLabel || e.period || '—'}</span></td>
                    <td>{e.serviceName || e.serviceId || '—'}</td>
                    <td className="num">{money0(e.amountRupees)}</td>
                    <td><StatusBadge value={e.status} /></td>
                    <td>{(e.dueAt || '').slice(0, 10) || '—'}</td>
                    <td>
                      {OPEN_LEDGER.includes(e.status) && (
                        <button
                          className="btn sm primary"
                          disabled={payingId === e.id}
                          onClick={() => payInvoice(e)}
                          title="Pay via verified Razorpay checkout"
                        >
                          {payingId === e.id ? 'Opening checkout…' : 'Pay now'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No invoices on the ledger{status ? ` for ${status}` : ''}.</Empty>}
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          Card payments for ledger invoices run through the same verified Razorpay checkout — see the Checkout page.
        </p>
      </Section>
    </Page>
  );
}
