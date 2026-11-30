import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { exceptionsList, activePolicyRules } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';

/** Admin → Compliance: policy posture, invoice exceptions and report export. */
export default function AdminCompliancePage() {
  const { state } = useStore();
  const invoices = state.invoices || [];
  const rules = activePolicyRules(state.policies || []);
  const exceptions = exceptionsList(invoices, rules);

  return (
    <Page
      title="Compliance"
      subtitle="Finance-policy posture and the exception register the AI workflow flags on every invoice batch."
      actions={<Link className="btn ghost" to="/admin/audit-logs">Exceptions workspace →</Link>}
    >
      <Section title="Policy posture" sub="active finance policy rules">
        <div className="co-kpis">
          <div className="co-kpi"><b>{state.policies?.length || 0}</b><small>Policies on record</small></div>
          <div className="co-kpi"><b>₹{(rules.approvalThresholdRupees ?? 50000).toLocaleString('en-IN')}</b><small>Approval threshold</small></div>
          <div className="co-kpi"><b>{rules.duplicateWindowDays ?? 30}d</b><small>Duplicate window</small></div>
          <div className="co-kpi"><b>{rules.maxInvoiceAgeDays ?? 180}d</b><small>Max invoice age</small></div>
        </div>
      </Section>

      <Section title="Exception register" sub={`${exceptions.length} flagged item(s)`}>
        {exceptions.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Invoice</th><th>Severity</th><th>Issue</th><th>Recommendation</th></tr></thead>
              <tbody>
                {exceptions.slice(0, 40).map((x, i) => (
                  <tr key={i}>
                    <td><span className="cellmain">{x.i.invoiceNumber || (x.i.file && x.i.file.originalName) || x.i.id}</span></td>
                    <td><span className={`badge ${x.sev === 'high' ? 'b-invalid' : 'b-pending_approval'}`}>{x.sev}</span></td>
                    <td><span className="cellsub">{x.d}</span></td>
                    <td>{x.rec}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No exceptions flagged — every processed invoice passed policy checks.</Empty>}
      </Section>

      <Section title="Compliance report" sub="server-generated report export">
        <p className="muted" style={{ fontSize: 13 }}>
          Generate the compliance report (GET /reports/compliance) for a chosen month; the content is produced by the
          backend from the real ledger.
        </p>
        <button
          className="btn primary"
          onClick={async () => {
            try {
              const content = await import('../services/admin.api.js').then((m) => m.adminApi.complianceReport());
              const w = window.open('', '_blank');
              if (w) {
                w.document.body.innerHTML = `<pre style="font-family:monospace;white-space:pre-wrap;padding:16px">${
                  String(content ?? '').replace(/[<&>]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]))
                }</pre>`;
              }
            } catch (e) {
              window.alert(e.message || 'Compliance report failed');
            }
          }}
        >
          {IC.file} Generate compliance report
        </button>
      </Section>
    </Page>
  );
}
