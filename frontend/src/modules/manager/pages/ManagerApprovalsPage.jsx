import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { money0, fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { ApprovalActions } from '../../admin/components/StaffTable.jsx';
import { useManagerApprovals } from '../hooks/useManagerOps.js';
import { matchesQuery } from '../../../shared/utilities/nav.js';

/** MANAGER → Approval Management: decide operations the workflow escalated. */
export default function ManagerApprovalsPage() {
  const { items, error, loading, decide, busyId } = useManagerApprovals();
  const [q, setQ] = useState('');
  const list = items.filter((a) => matchesQuery(a, q, ['invoiceNumber', 'invoiceId', 'vendorName']));

  return (
    <Page
      title="Approval Management"
      subtitle="Human decisions the AI workflow escalated within your permitted authority. Decisions POST to /approvals/:id/approve|reject."
      actions={<Link className="btn ghost" to="/manager/operations">Full approval workspace →</Link>}
    >
      <Section title="Pending decisions" sub={`${items.length} awaiting`}>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search invoice or vendor…" />
        </Toolbar>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !items.length ? (
          <Empty>Loading approvals…</Empty>
        ) : list.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Invoice</th><th>Vendor</th><th className="num">Amount</th><th>Waiting since</th><th></th></tr></thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.approvalId}>
                    <td><span className="cellmain">{a.invoiceNumber || a.invoiceId}</span></td>
                    <td>{a.vendorName || '—'}</td>
                    <td className="num">{money0(a.amountRupees)}</td>
                    <td>{fmtDT(a.createdAt)}</td>
                    <td><ApprovalActions approval={a} onDecide={decide} busy={busyId === a.approvalId} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Approval queue is clear.</Empty>}
      </Section>
    </Page>
  );
}
