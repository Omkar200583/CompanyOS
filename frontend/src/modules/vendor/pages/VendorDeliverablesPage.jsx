import React from 'react';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Deliverables: what you have submitted to the firm. */
export default function VendorDeliverablesPage() {
  const { deliverables, errors } = useVendorAccount();
  const items = deliverables.items || [];

  return (
    <Page
      title="Deliverables"
      subtitle="Everything submitted against your work orders, with delivery status and audit references."
      actions={<button className="btn ghost" onClick={() => deliverables.reload()}>Refresh</button>}
    >
      <Section title="Submitted deliverables" sub={`${items.length} record(s) · live /vendor/deliverables`}>
        {errors.deliverables && <div className="err-box show">⚠ {errors.deliverables}</div>}
        {deliverables.loading && !items.length ? (
          <Empty>Loading deliverables…</Empty>
        ) : items.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {items.map((d, i) => (
              <div key={d.id || d._id || i} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 13, display: 'grid', gap: 6 }}>
                <div className="flex" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13.5 }}>{d.title || 'Deliverable'}</b>
                  <StatusBadge value={d.deliveryStatus || d.status || 'submitted'} />
                </div>
                <p className="cellsub" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{d.summary || d.description || ''}</p>
                <div className="cellsub" style={{ fontSize: 11 }}>
                  {d.workOrderId ? <>Work order: <code>{d.workOrderId}</code> · </> : null}
                  {fmtDT(d.createdAt || d.submittedAt)}
                  {d.auditHash ? <> · SHA-256 <code>{String(d.auditHash).slice(0, 12)}…</code></> : null}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty>No deliverables submitted yet — submit from a work order's detail page.</Empty>}
      </Section>
    </Page>
  );
}
