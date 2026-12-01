import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, Loading, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import { useEmployeeQueue } from '../hooks/useEmployeeOps.js';
import { useStore } from '../../../store.jsx';
import { isInFlight } from '../../../shared/utilities/jobStatus.js';

const REQ_BADGE = {
  DRAFT: 'b-uploaded', DOCS_PENDING: 'b-pending_approval', IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval', COMPLETED: 'b-completed', REJECTED: 'b-invalid', FAILED: 'b-invalid',
};

/** EMPLOYEE → My Tasks: the live expert queue plus department engagements. */
export default function EmployeeTasksPage() {
  const { state } = useStore();
  const { items: queue, error, loading, reload } = useEmployeeQueue();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('queue');

  const requests = state.serviceRequests || [];
  const open = requests.filter((r) => isInFlight(r.processingStatus));
  const done = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const list =
    scope === 'queue'
      ? queue.filter((item) => {
          const sr = item.serviceRequest || item;
          return matchesQuery(sr, q, ['title', 'requestedDomain']);
        })
      : (scope === 'open' ? open : done).filter((r) => matchesQuery(r, q, ['title', 'requestedDomain']));

  return (
    <Page
      title="My Tasks"
      subtitle="Your assigned work: the expert sign-off queue (live /workbench/queue) and department engagements in flight."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section
        title={scope === 'queue' ? 'Expert sign-off queue' : scope === 'open' ? 'Open engagements' : 'Completed work'}
        sub={scope === 'queue' ? 'live /workbench/queue' : 'live /service-requests'}
        right={
          <Toolbar>
            <span className="tabs">
              <button className={scope === 'queue' ? 'on' : ''} onClick={() => setScope('queue')}>Sign-off queue ({queue.length})</button>
              <button className={scope === 'open' ? 'on' : ''} onClick={() => setScope('open')}>In progress ({open.length})</button>
              <button className={scope === 'done' ? 'on' : ''} onClick={() => setScope('done')}>Completed ({done.length})</button>
            </span>
            <SearchInput value={q} onChange={setQ} placeholder="Search engagement…" />
          </Toolbar>
        }
      >
        {error && scope === 'queue' && <div className="err-box show">⚠ {error}</div>}
        {loading && scope === 'queue' && !queue.length ? (
          <Loading />
        ) : list.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Engagement</th>
                  <th>Client</th>
                  <th>Domain</th>
                  <th>SLA due</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {list.map((item) => {
                  const sr = item.serviceRequest || item;
                  const id = sr.id || item.serviceRequestId;
                  return (
                    <tr key={sr.id || id || item.deliverable?.id}>
                      <td><span className="cellmain">{sr.title}</span></td>
                      <td>{item.clientCompany?.name || sr.clientCompanyId || '—'}</td>
                      <td><span className="chip">{sr.requestedDomain}</span></td>
                      <td>{fmtDT(sr.slaDueAt)}</td>
                      <td>
                        <span className={`badge ${item.deliverable ? 'b-pending_approval' : REQ_BADGE[sr.processingStatus] || 'b-uploaded'}`}>
                          {item.deliverable?.expertSignOff?.status || sr.processingStatus || 'open'}
                        </span>
                      </td>
                      <td>{id && <Link className="btn sm ghost" to={`/employee/tasks/${id}`}>Open</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>{scope === 'queue' ? 'No items in the expert queue right now.' : scope === 'open' ? 'No open engagements.' : 'Nothing completed yet.'}</Empty>
        )}
      </Section>
    </Page>
  );
}
