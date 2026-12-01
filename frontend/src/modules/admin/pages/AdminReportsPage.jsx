import React from 'react';
import IC from '../../../components.jsx';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';

/** Admin → Reports: server-side exports (invoice CSV, ledger CSV, compliance report). */
export default function AdminReportsPage() {
  const { state, actions } = useStore();
  const invoices = state.invoices || [];
  const audit = state.audit || [];

  return (
    <Page
      title="Reports"
      subtitle="Server-generated exports and reporting views. Every export is produced by the backend from live data — no client-side fabrication."
      actions={
        <span className="co-actions-row">
          <button className="btn primary" onClick={() => actions.exportCsv()}>{IC.download || IC.file} Invoice CSV</button>
          <button className="btn" onClick={() => actions.downloadBillingLedgerCsv().catch((e) => actions.toast(e.message || 'Export failed'))}>Billing ledger CSV</button>
        </span>
      }
    >
      <div className="grid g-2">
        <Section title="Available reports">
          <div style={{ display: 'grid', gap: 10 }}>
            <div><b>Invoice export (CSV)</b><div className="cellsub">GET /reports/export?format=csv — all processed invoices with extraction results.</div></div>
            <div><b>Billing ledger export (CSV)</b><div className="cellsub">GET /billing/ledger/export.csv — subscription billing history.</div></div>
            <div><b>Compliance report</b><div className="cellsub">GET /reports/compliance — generated on the Compliance page.</div></div>
            <div><b>Financial analytics</b><div className="cellsub">Interactive charts live on the Analytics page.</div></div>
            <div><b>Audit timeline</b><div className="cellsub">Admin-only log on the Audit Logs page.</div></div>
          </div>
        </Section>
        <Section title="Data coverage" sub="what the current dataset contains">
          {invoices.length || audit.length ? (
            <div className="co-kpis">
              <div className="co-kpi"><b>{invoices.length}</b><small>Invoices</small></div>
              <div className="co-kpi"><b>{audit.length}</b><small>Audit entries</small></div>
              <div className="co-kpi"><b>{(state.serviceRequests || []).length}</b><small>Service requests</small></div>
              <div className="co-kpi"><b>{(state.billingLedger || []).length}</b><small>Ledger entries</small></div>
            </div>
          ) : <Empty>No reportable data yet.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
