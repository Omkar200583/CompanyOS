import React, { useState } from 'react';
import { useStore } from '../../../store.jsx';
import { money0 } from '../../../format.js';
import IC from '../../../components.jsx';
import { Page, Section, Empty, Loading, StatusBadge, Toolbar } from '../../../shared/components/ui.jsx';
import { useBillingLedger } from '../hooks/useAdminOps.js';
import { adminApi } from '../services/admin.api.js';

const LEDGER_STATUS = ['', 'PENDING', 'PAID', 'OVERDUE', 'CANCELLED'];

/** Admin → Finance Management: billing ledger, collections and exports. */
export default function AdminFinancePage() {
  const { state, actions } = useStore();
  const [status, setStatus] = useState('');
  const { items: entries, error, loading, reload } = useBillingLedger(status || undefined);
  const summary = state.billingSummary || {};

  async function exportLedger() {
    try {
      const csv = await adminApi.exportLedgerCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'companyos-billing-ledger.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      actions.toast('Billing ledger CSV exported');
    } catch (e) {
      actions.toast(e.message || 'Export failed');
    }
  }

  return (
    <Page
      title="Finance Management"
      subtitle="Subscription billing ledger across all customers — billed, collected and outstanding amounts, with CSV exports."
      actions={
        <span className="co-actions-row">
          <button className="btn ghost" onClick={exportLedger}>{IC.download || IC.file} Export ledger CSV</button>
          <button className="btn ghost" onClick={() => actions.exportCsv()}>Invoice CSV</button>
        </span>
      }
    >
      <div className="grid g-stats">
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.totalBilledRupees ?? 0)}</b><div className="cellsub">Total billed</div></div>
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.paidAmountRupees ?? 0)}</b><div className="cellsub">Collected</div></div>
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{money0(summary.outstandingAmountRupees ?? 0)}</b><div className="cellsub">Outstanding</div></div>
        <div className="card" style={{ padding: 14 }}><b style={{ fontSize: 19 }}>{entries.filter((e) => e.status === 'PENDING' || e.status === 'OVERDUE').length}</b><div className="cellsub">Unpaid entries</div></div>
      </div>

      <Section
        title="Billing ledger"
        sub="live /billing/ledger"
        right={
          <Toolbar>
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter ledger by status">
              {LEDGER_STATUS.map((s) => <option key={s} value={s}>{s || 'All statuses'}</option>)}
            </select>
          </Toolbar>
        }
      >
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !entries.length ? (
          <Loading />
        ) : entries.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Period</th><th>Customer</th><th>Service</th><th className="num">Amount</th><th>Status</th><th>Due</th></tr></thead>
              <tbody>
                {entries.slice(0, 50).map((e) => (
                  <tr key={e.id}>
                    <td><span className="cellmain">{e.periodLabel || e.period || '—'}</span></td>
                    <td>{e.clientCompanyName || e.clientCompanyId || '—'}</td>
                    <td>{e.serviceName || e.serviceId || '—'}</td>
                    <td className="num">{money0(e.amountRupees)}</td>
                    <td><StatusBadge value={e.status} /></td>
                    <td>{(e.dueAt || '').slice(0, 10) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No billing ledger entries{status ? ` with status ${status}` : ''}.</Empty>}
      </Section>
    </Page>
  );
}
