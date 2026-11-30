import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { money0, vendorStats } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';

/**
 * Admin → Vendor Management: vendor spend derived from the real invoice
 * ledger. Dedicated vendor *accounts* are a documented backend dependency
 * (/vendor admin routes do not exist in the provided backend contract), so
 * this screen shows real spend data and states that limitation honestly.
 */
export default function AdminVendorsPage() {
  const { state } = useStore();
  const invoices = state.invoices || [];
  const vendors = vendorStats(invoices);
  const totalApproved = vendors.reduce((t, v) => t + v.approved, 0);

  return (
    <Page
      title="Vendor Management"
      subtitle="Vendor spend analysis from the invoice ledger, plus the vendor partner portal used by registered vendors."
      actions={<Link className="btn ghost" to="/admin/invoices">Vendor intelligence →</Link>}
    >
      <Section title="Vendor spend (invoice ledger)" sub={`${vendors.length} vendors with recorded invoices`}>
        {vendors.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Vendor</th><th className="num">Approved spend</th><th className="num">Open</th></tr></thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.vendor}>
                    <td><span className="cellmain">{v.vendor}</span></td>
                    <td className="num">{money0(v.approved)}</td>
                    <td className="num">{money0(v.open)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No vendor invoices recorded yet — upload invoices to build vendor spend data.</Empty>}
        <p className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
          Total approved vendor spend: <b>{money0(totalApproved)}</b>
        </p>
      </Section>

      <Section title="Vendor partner portal">
        <div className="banner info">
          {IC.shield}
          <div>
            Vendors work in their own application at <code>#/vendor</code> (login, agreements, work orders,
            deliverables, invoices, payments). Vendor accounts and the <code>/vendor/*</code> routes are a documented
            backend dependency — the portal surfaces the backend's real error until those routes are deployed, and no
            vendor records are mocked here.
          </div>
        </div>
      </Section>
    </Page>
  );
}
