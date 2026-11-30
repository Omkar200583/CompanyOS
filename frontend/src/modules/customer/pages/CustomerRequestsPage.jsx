import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, Loading, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import { useServiceRequests } from '../hooks/useCustomerOps.js';

const REQ_BADGE = {
  // canonical A2 lifecycle
  SUBMITTED: 'b-uploaded', DOCUMENT_PENDING: 'b-pending_approval', DOCUMENT_REVIEW: 'b-processing',
  AI_PROCESSING: 'b-processing', HUMAN_REVIEW: 'b-pending_approval', APPROVAL_PENDING: 'b-pending_approval',
  QUALITY_CHECK: 'b-processing', DELIVERABLE_READY: 'b-completed', REQUEST_CHANGES: 'b-pending_approval',
  // legacy lifecycle
  DRAFT: 'b-uploaded', DOCS_PENDING: 'b-pending_approval', IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval',
  // terminal
  COMPLETED: 'b-completed', REJECTED: 'b-invalid', FAILED: 'b-invalid', CANCELLED: 'b-invalid',
};
const CLOSED = ['COMPLETED', 'REJECTED', 'CANCELLED'];

/** CUSTOMER → Service Requests: every engagement with status & SLA. */
export default function CustomerRequestsPage() {
  const { items, error, loading, reload } = useServiceRequests();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('open');

  const open = items.filter((r) => !CLOSED.includes(r.processingStatus));
  const closed = items.filter((r) => CLOSED.includes(r.processingStatus));
  const list = (scope === 'open' ? open : closed).filter((r) => matchesQuery(r, q, ['title', 'requestedDomain']));

  return (
    <Page
      title="Service Requests"
      subtitle="Track every engagement through the firm's AI workflow — status, documents and SLA due dates are live from the backend."
      actions={<Link className="btn primary" to="/user/services">New request</Link>}
    >
      <Section
        title={scope === 'open' ? 'Open requests' : 'Completed & closed'}
        sub={`${list.length} request(s)`}
        right={
          <Toolbar>
            <span className="tabs">
              <button className={scope === 'open' ? 'on' : ''} onClick={() => setScope('open')}>Open ({open.length})</button>
              <button className={scope === 'closed' ? 'on' : ''} onClick={() => setScope('closed')}>Closed ({closed.length})</button>
            </span>
            <SearchInput value={q} onChange={setQ} placeholder="Search title or domain…" />
          </Toolbar>
        }
      >
        <Toolbar />
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !items.length ? (
          <Loading />
        ) : list.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Request</th><th>Department</th><th>Status</th><th>Documents</th><th>SLA due</th><th></th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/user/requests/${r.id}`} className="cellmain" style={{ color: 'var(--text)' }}>{r.title}</Link>
                      <span className="cellsub" style={{ display: 'block' }}>created {fmtDT(r.createdAt)}</span>
                    </td>
                    <td><span className="chip">{r.requestedDomain}</span></td>
                    <td><span className={`badge ${REQ_BADGE[r.processingStatus] || 'b-uploaded'}`}>{r.processingStatus}</span></td>
                    <td>{(r.inputDocuments || []).length} file(s)</td>
                    <td>{fmtDT(r.slaDueAt)}</td>
                    <td><Link className="btn sm ghost" to={`/user/requests/${r.id}`}>Track</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{scope === 'open' ? 'No open requests. Start one from the Service Catalog.' : 'No closed requests yet.'}</Empty>}
      </Section>
    </Page>
  );
}
