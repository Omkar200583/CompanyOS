import React from 'react';
import { Link } from 'react-router-dom';
import { fmtDT, PIPELINE, PIPELINE_DESC } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatusBadge, Empty } from '../../../shared/components/ui.jsx';

/** Admin → Workflow Management: the AI pipeline stages and live executions. */
export default function AdminWorkflowsPage() {
  const { state } = useStore();
  const executions = state.executions || [];

  return (
    <Page
      title="Workflow Management"
      subtitle="The service-delivery pipeline every engagement passes through, and the live AI workflow executions currently in flight."
      actions={<Link className="btn ghost" to="/admin/operations">Workflow Monitor →</Link>}
    >
      <Section title="Pipeline stages" sub="the standard CompanyOS delivery workflow">
        <div className="co-pipeline">
          {PIPELINE.map((p, i) => (
            <div key={p} className="co-pipeline-step" title={PIPELINE_DESC[p] || ''}>
              <span className="co-pipeline-num">{i + 1}</span>
              <div>
                <b style={{ fontSize: 13 }}>{p.replace(/_/g, ' ')}</b>
                <div className="cellsub">{PIPELINE_DESC[p]}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Live executions" sub="click a row for the full execution trace">
        {executions.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Execution</th><th>Status</th><th>Updated</th><th></th></tr></thead>
              <tbody>
                {executions.slice(0, 20).map((e) => (
                  <tr key={e.executionId}>
                    <td><code>{e.executionId?.slice(0, 18)}…</code></td>
                    <td><StatusBadge value={e.status} /></td>
                    <td>{fmtDT(e.updatedAt)}</td>
                    <td><Link className="btn sm ghost" to={`/admin/workflows`}>Details</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No executions recorded yet.</Empty>}
      </Section>
    </Page>
  );
}
