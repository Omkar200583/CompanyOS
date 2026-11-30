import React from 'react';
import IC from '../../../components.jsx';
import { Page, Section, Empty, DependencyNote } from '../../../shared/components/ui.jsx';
import { useSla } from '../hooks/useManagerOps.js';

/** MANAGER → SLA Management: compliance metrics and policies (phase-3 contracts). */
export default function ManagerSlaPage() {
  const { sla, policies, error, reload } = useSla();

  return (
    <Page
      title="SLA Management"
      subtitle="Service-level compliance for department engagements and the policies that drive alerting. Data comes from the SLA endpoints (GET /sla/compliance, GET /sla/policies)."
      actions={<button className="btn ghost" onClick={() => reload()}>Re-evaluate</button>}
    >
      <Section title="Compliance" sub="current period">
        {error ? (
          <div className="err-box show">⚠ {error}</div>
        ) : sla ? (
          <div className="co-sla-grid">
            <div className="co-sla-cell"><b>{sla.slaCompliancePercent ?? '—'}%</b><small>Compliance</small></div>
            <div className="co-sla-cell"><b>{sla.breachedCount ?? 0}</b><small>Breached</small></div>
            <div className="co-sla-cell"><b>{sla.atRiskCount ?? 0}</b><small>At risk</small></div>
            <div className="co-sla-cell"><b>{sla.totalRequests ?? '—'}</b><small>Total requests</small></div>
          </div>
        ) : <Empty>Loading…</Empty>}
      </Section>

      <Section title="SLA policies" sub="alert rules in force">
        {policies.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Policy</th><th>Warning window</th><th>Escalation</th><th>Active</th></tr></thead>
              <tbody>
                {policies.map((p, i) => (
                  <tr key={p.id || p._id || i}>
                    <td><span className="cellmain">{p.name || p.department || 'Policy'}</span></td>
                    <td>{p.warningHours ? p.warningHours + 'h before due' : p.warningMinutes ? p.warningMinutes + ' min before due' : '—'}</td>
                    <td>{p.escalationMinutes || p.escalationHours || '—'}</td>
                    <td>{p.active !== false ? <span className="badge b-approved">Active</span> : <span className="badge b-neutral">Inactive</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No SLA policies returned by the backend.</Empty>}
      </Section>

      <DependencyNote>
        {IC.shield} Policy creation, evaluation runs and schedule automation live in the Phase-3 operations tools
        (<code>/sla/policies</code> POST, <code>/sla/evaluate</code>, <code>/operations/schedules</code>) — open them
        from the legacy <b>Client Value &amp; Operations</b> screen; the Manager app reads the same live data.
      </DependencyNote>
    </Page>
  );
}
