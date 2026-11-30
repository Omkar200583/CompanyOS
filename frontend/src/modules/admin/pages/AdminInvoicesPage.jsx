import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { money0, monthOf, monthKeys, monthLabel, invLabel, STATUS_LABEL } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Toolbar, SearchInput } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';

const INVOICE_BADGE = {
  uploaded: 'b-uploaded', processing: 'b-processing', approved: 'b-approved',
  pending_approval: 'b-pending_approval', duplicate: 'b-invalid', invalid: 'b-invalid', rejected: 'b-invalid',
};

/** Admin → Invoices: company-wide invoice inbox with month + search filters. */
export default function AdminInvoicesPage() {
  const { state } = useStore();
  const invoices = state.invoices || [];
  const [q, setQ] = useState('');
  const [month, setMonth] = useState('');

  const months = monthKeys(invoices);
  const filtered = invoices
    .filter((i) => !month || monthOf(i) === month)
    .filter((i) => matchesQuery({ v: invLabel(i), vendor: i.vendorName }, q, ['v', 'vendor']));

  return (
    <Page
      title="Invoices"
      subtitle="All vendor invoices processed by the AI workflow, with extraction status and approval trail."
      actions={<Link className="btn ghost" to="/admin/finance">Invoice inbox →</Link>}
    >
      <Section
        title="Invoice register"
        sub={`${filtered.length} of ${invoices.length} invoices`}
        right={
          <Toolbar>
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Filter by month">
              <option value="">All months</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <SearchInput value={q} onChange={setQ} placeholder="Search invoice or vendor…" />
          </Toolbar>
        }
      >
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Invoice</th><th>Vendor</th><th className="num">Amount</th><th>Status</th><th>Date</th><th></th></tr></thead>
              <tbody>
                {filtered.slice(0, 60).map((i) => (
                  <tr key={i.id}>
                    <td><span className="cellmain">{invLabel(i)}</span></td>
                    <td>{i.vendorName || '—'}</td>
                    <td className="num">{money0(i.grandTotal)}</td>
                    <td><span className={`badge ${INVOICE_BADGE[i.status] || 'b-neutral'}`}>{STATUS_LABEL[i.status] || i.status}</span></td>
                    <td>{(i.invoiceDate || '').slice(0, 10) || '—'}</td>
                    <td><Link className="btn sm ghost" to={`/admin/finance`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No invoices yet — upload vendor invoices from the legacy upload screen or process new ones.</Empty>}
      </Section>
    </Page>
  );
}
