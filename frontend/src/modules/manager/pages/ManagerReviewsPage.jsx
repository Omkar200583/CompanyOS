import React from 'react';
import { Link } from 'react-router-dom';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';
import { useWorkQueue } from '../hooks/useManagerOps.js';
import { fmtDT } from '../../../format.js';

/** MANAGER → Deliverable Reviews: expert queue awaiting sign-off. */
export default function ManagerReviewsPage() {
  const { items: queue, error, loading, reload } = useWorkQueue();

  return (
    <Page
      title="Deliverable Reviews"
      subtitle="Engagements whose deliverables await expert sign-off. Open an engagement to review it and record a decision."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Awaiting sign-off" sub="live /workbench/queue">
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !queue.length ? (
          <Empty>Loading queue…</Empty>
        ) : queue.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Engagement</th><th>Client</th><th>Department</th><th>SLA due</th><th>Sign-off</th><th></th></tr></thead>
              <tbody>
                {queue.map((item) => {
                  const sr = item.serviceRequest || item;
                  return (
                    <tr key={sr.id || item.serviceRequestId}>
                      <td><span className="cellmain">{sr.title}</span></td>
                      <td>{item.clientCompany?.name || sr.clientCompanyId || '—'}</td>
                      <td><span className="chip">{sr.requestedDomain}</span></td>
                      <td>{fmtDT(sr.slaDueAt)}</td>
                      <td><span className="badge b-pending_approval">{item.deliverable?.expertSignOff?.status || 'pending'}</span></td>
                      <td><Link className="btn sm ghost" to={`/manager/deliverable-reviews/${sr.id || item.serviceRequestId}`}>Review →</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>No deliverables awaiting review.</Empty>}
        <div style={{ marginTop: 10 }}>
          <Link className="btn sm ghost" to="/manager/tasks">Create new assignments →</Link>
        </div>
      </Section>
    </Page>
  );
}
