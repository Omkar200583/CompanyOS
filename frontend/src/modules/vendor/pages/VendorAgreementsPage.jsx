import React from 'react';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Agreements: the partner contracts on record. */
export default function VendorAgreementsPage() {
  const { agreements, errors } = useVendorAccount();
  const items = agreements.items || [];

  return (
    <Page
      title="Agreements"
      subtitle="Your supplier agreements with the firm — scope, period and status, exactly as recorded by the backend."
      actions={<button className="btn ghost" onClick={() => agreements.reload()}>Refresh</button>}
    >
      <Section title="Agreements" sub={`${items.length} on record · live /vendor/agreements`}>
        {errors.agreements && <div className="err-box show">⚠ {errors.agreements}</div>}
        {agreements.loading && !items.length ? (
          <Empty>Loading agreements…</Empty>
        ) : items.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Agreement</th><th>Scope</th><th>Period</th><th>Status</th></tr></thead>
              <tbody>
                {items.map((a, i) => (
                  <tr key={a.id || a._id || i}>
                    <td><span className="cellmain">{a.title || a.name || 'Agreement'}</span></td>
                    <td>{a.scope || a.services?.join(', ') || '—'}</td>
                    <td>{fmtDT(a.startDate)} → {fmtDT(a.endDate)}</td>
                    <td><span className="badge b-approved">{a.status || 'active'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No agreements on record for this account.</Empty>}
      </Section>
    </Page>
  );
}
