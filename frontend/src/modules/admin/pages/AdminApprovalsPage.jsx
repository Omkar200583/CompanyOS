import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import { money0, fmtDT } from '../../../format.js';
import { Page, Section, Empty, Loading, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { ApprovalActions } from '../components/StaffTable.jsx';
import { useApprovals } from '../hooks/useAdminOps.js';
import { matchesQuery } from '../../../shared/utilities/nav.js';

/** Admin → Approval Management: decide pending human-in-the-loop approvals. */
export default function AdminApprovalsPage() {
  const { state } = useStore();
  const { items, error, loading, decide, busyId } = useApprovals();
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('pending');

  const decided = (state.approvals || []).filter((a) => a.status !== 'pending');
  const list = (scope === 'pending' ? items : decided).filter((a) =>
    matchesQuery(a, q, ['invoiceNumber', 'invoiceId', 'vendorName']),
  );

  return (
    <Page
      title="Approval Management"
      subtitle="Human-in-the-loop decisions the AI workflow escalated. Approvals POST to /approvals/:id/approve|reject; the workflow resumes server-side."
      actions={<Link className="btn ghost" to="/admin/operations">Full approval workspace →</Link>}
    >
      <Section
        title={scope === 'pending' ? 'Pending decisions' : 'Decision history'}
        sub={`${scope === 'pending' ? items.length : decided.length} record(s)`}
        right={
          <span className="tabs">
            <button className={scope === 'pending' ? 'on' : ''} onClick={() => setScope('pending')}>Pending</button>
            <button className={scope === 'history' ? 'on' : ''} onClick={() => setScope('history')}>History</button>
          </span>
        }
      >
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search invoice or vendor…" />
        </Toolbar>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && scope === 'pending' && !items.length ? (
          <Loading />
        ) : list.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Invoice</th><th>Vendor</th><th className="num">Amount</th><th>{scope === 'pending' ? 'Waiting since' : 'Decided'}</th><th>Status</th>{scope === 'pending' && <th></th>}</tr>
              </thead>
              <tbody>
                {list.slice(0, 40).map((a) => (
                  <tr key={a.approvalId}>
                    <td><span className="cellmain">{a.invoiceNumber || a.invoiceId}</span></td>
                    <td>{a.vendorName || '—'}</td>
                    <td className="num">{money0(a.amountRupees)}</td>
                    <td>{fmtDT(a.createdAt || a.decidedAt)}</td>
                    <td><span className={`badge ${a.status === 'pending' ? 'b-pending_approval' : a.status === 'approved' ? 'b-approved' : 'b-invalid'}`}>{a.status}</span></td>
                    {scope === 'pending' && (
                      <td><ApprovalActions approval={a} onDecide={decide} busy={busyId === a.approvalId} /></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{scope === 'pending' ? 'Approval queue is clear.' : 'No decisions recorded yet.'}</Empty>}
      </Section>
    </Page>
  );
}
