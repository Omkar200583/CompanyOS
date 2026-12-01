import React, { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { fmtDT } from '../format.js';

const fmtMoney = (val) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(val || 0));

export function BillingLedgerView() {
  const { state, actions } = useStore();
  const [statusFilter, setStatusFilter] = useState('');
  const [runningTick, setRunningTick] = useState(false);

  const isFirmStaff = state.user?.role === 'admin' || state.user?.role === 'manager';

  async function refresh() {
    await actions.loadBillingLedger(statusFilter || undefined);
    if (isFirmStaff) {
      await actions.loadSchedulerStatus();
    }
  }

  useEffect(() => {
    refresh().catch(() => {});
  }, [statusFilter]);

  async function handleRunSchedulerNow() {
    setRunningTick(true);
    try {
      const r = await actions.runSchedulerTickNow();
      actions.toast(
        `Scheduler tick complete: ${r.report?.generatedNotifications ?? 0} alerts, ${r.report?.renewalLedgerInvoicesCreated ?? 0} renewal invoices`
      );
    } catch (e) {
      actions.toast(e.message || 'Scheduler tick failed');
    } finally {
      setRunningTick(false);
    }
  }

  const entries = state.billingLedger || [];
  const summary = state.billingSummary || {
    totalInvoices: 0,
    paidCount: 0,
    outstandingCount: 0,
    totalBilledRupees: 0,
    paidAmountRupees: 0,
    outstandingAmountRupees: 0,
  };
  const sched = state.schedulerStatus;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Subscription Billing Ledger & Invoice History</h2>
          <p className="sub" style={{ margin: '4px 0 0' }}>
            Billed: <b>{fmtMoney(summary.totalBilledRupees)}</b> · Paid: <b>{fmtMoney(summary.paidAmountRupees)}</b> · Open Balance: <b>{fmtMoney(summary.outstandingAmountRupees)}</b>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 150 }}>
            <option value="">All Invoices</option>
            <option value="issued">Issued</option>
            <option value="paid">Paid</option>
            <option value="overdue">Overdue</option>
          </select>
          <button
            className="btn sm"
            type="button"
            onClick={() => actions.downloadBillingLedgerCsv(statusFilter || undefined).catch((e) => actions.toast(e.message))}
          >
            Export CSV
          </button>
          {isFirmStaff && (
            <button className="btn primary sm" disabled={runningTick} onClick={handleRunSchedulerNow}>
              {runningTick ? 'Running Scheduler…' : 'Run Renewal & SLA Job Now'}
            </button>
          )}
        </div>
      </div>

      {isFirmStaff && sched && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <b>Background Renewal & SLA Scheduler</b>
              <div className="sub">
                Status: {sched.isRunning ? 'Active Timer' : 'On-Demand / Stopped'} · Ticks: {sched.totalTicks} · Interval: {Math.round(sched.intervalMs / 1000)}s
              </div>
            </div>
            <div className="sub">
              Last Run: {sched.lastRunAt ? fmtDT(sched.lastRunAt) : 'Not run yet'}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        {entries.length === 0 ? (
          <p className="sub" style={{ margin: 0 }}>No subscription billing invoices found yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Service & Cycle</th>
                  <th>Billing Period</th>
                  <th>Base + GST</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((inv) => {
                  const id = inv._id || inv.id;
                  return (
                    <tr key={id}>
                      <td><code>{inv.invoiceNumber}</code></td>
                      <td>
                        <b>{inv.serviceName}</b>
                        <div className="sub">{inv.billingCycle} · {inv.billingReason}</div>
                      </td>
                      <td>
                        <small>{fmtDT(inv.periodStart)} — {fmtDT(inv.periodEnd)}</small>
                      </td>
                      <td>
                        <small>{fmtMoney(inv.amountRupees)} + {fmtMoney(inv.gstAmountRupees)} ({inv.gstRatePercent}%)</small>
                      </td>
                      <td><b>{fmtMoney(inv.totalAmountRupees)}</b></td>
                      <td><span className={`badge ${inv.status === 'paid' ? 'b-approved' : 'b-pending'}`}>{inv.status.toUpperCase()}</span></td>
                      <td>
                        {inv.status !== 'paid' && inv.status !== 'void' ? (
                          <button
                            className="btn primary sm"
                            onClick={() => {
                              // Manual adjustment: admins only, reason required, audited.
                              // Customers/payments go through verified Razorpay checkout instead.
                              const reason = window.prompt('Manual payment adjustment — reason (min 3 chars):');
                              if (!reason || reason.trim().length < 3) return;
                              actions.markBillingInvoicePaid(id, { reason: reason.trim() }).catch((e) => actions.toast(e.message));
                            }}
                          >
                            Record Payment
                          </button>
                        ) : (
                          <span className="sub">{inv.paidAt ? fmtDT(inv.paidAt) : 'Settled'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}




