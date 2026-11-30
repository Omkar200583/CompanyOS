import React from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Work Orders: assigned work with per-order details. */
export default function VendorWorkOrdersPage() {
  const { assignments, errors } = useVendorAccount();
  const items = assignments.items || [];
  const open = items.filter((a) => !['COMPLETED', 'DONE'].includes(a.status || a.processingStatus));
  const closed = items.filter((a) => ['COMPLETED', 'DONE'].includes(a.status || a.processingStatus));

  return (
    <Page
      title="Work Orders"
      subtitle="Work assigned to your organization. You only ever see your own authorized records."
      actions={<button className="btn ghost" onClick={() => assignments.reload()}>Refresh</button>}
    >
      <Section title="Open work orders" sub={`${open.length} active · live /vendor/assignments`}>
        {errors.assignments && <div className="err-box show">⚠ {errors.assignments}</div>}
        {assignments.loading && !items.length ? (
          <Empty>Loading assignments…</Empty>
        ) : open.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Work order</th><th>Department</th><th>Status</th><th>Due</th><th></th></tr></thead>
              <tbody>
                {open.map((a, i) => (
                  <tr key={a.id || a._id || i}>
                    <td><span className="cellmain">{a.title || a.taskName || 'Assignment'}</span></td>
                    <td><span className="chip">{a.department || a.serviceDomain || '—'}</span></td>
                    <td><StatusBadge value={a.status || a.processingStatus || 'open'} /></td>
                    <td>{fmtDT(a.dueAt || a.slaDueAt)}</td>
                    <td><Link className="btn sm ghost" to={`/vendor/work-orders/${a.id || a._id}`}>Details</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No open work orders.</Empty>}
      </Section>

      <Section title="Completed work" sub={`${closed.length} record(s)`}>
        {closed.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Work order</th><th>Department</th><th>Completed</th></tr></thead>
              <tbody>
                {closed.map((a, i) => (
                  <tr key={a.id || a._id || i}>
                    <td><span className="cellmain">{a.title || a.taskName || 'Assignment'}</span></td>
                    <td><span className="chip">{a.department || a.serviceDomain || '—'}</span></td>
                    <td>{fmtDT(a.completedAt || a.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nothing completed yet.</Empty>}
      </Section>
    </Page>
  );
}
