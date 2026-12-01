import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { Page, Section } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';

/** MANAGER → Reports: team & department reporting exports. */
export default function ManagerReportsPage() {
  const { state, actions } = useStore();
  const requests = state.serviceRequests || [];
  const team = state.users || [];

  return (
    <Page
      title="Reports"
      subtitle="Operational reporting for your department: exports come from the backend, live numbers come from the store."
    >
      <Section title="Exports" sub="server-generated">
        <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={() => actions.exportCsv()}>{IC.download || IC.file} Invoice CSV</button>
          <button className="btn" onClick={() => actions.downloadBillingLedgerCsv().catch((e) => actions.toast(e.message || 'Export failed'))}>Billing ledger CSV</button>
        </div>
      </Section>

      <Section title="Live operational snapshot">
        <div className="co-kpis">
          <div className="co-kpi"><b>{requests.length}</b><small>Engagements</small></div>
          <div className="co-kpi"><b>{requests.filter((r) => r.processingStatus === 'COMPLETED').length}</b><small>Completed</small></div>
          <div className="co-kpi"><b>{team.length}</b><small>Team members visible</small></div>
          <div className="co-kpi"><b>{(state.executions || []).length}</b><small>Workflow executions</small></div>
        </div>
        <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link className="btn ghost sm" to="/manager/operations">Operations monitor →</Link>
          <Link className="btn ghost sm" to="/manager/sla">SLA performance →</Link>
        </div>
      </Section>
    </Page>
  );
}
