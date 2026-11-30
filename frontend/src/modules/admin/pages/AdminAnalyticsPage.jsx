import React from 'react';
import { Link } from 'react-router-dom';
import { MonthlyBars, StatusDonut } from '../../../charts.jsx';
import { approvedByMonth, pendingByMonth, monthKeys, monthLabel, vendorStats, money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';

/** Admin → Analytics: financial analytics computed from the live invoice ledger. */
export default function AdminAnalyticsPage() {
  const { state } = useStore();
  const invoices = state.invoices || [];
  const months = monthKeys(invoices);
  const approved = approvedByMonth(invoices);
  const pending = pendingByMonth(invoices);
  const vendors = vendorStats(invoices);

  const segs = [
    { label: 'Approved', value: invoices.filter((i) => i.status === 'approved').length, color: 'var(--success)' },
    { label: 'Pending approval', value: invoices.filter((i) => i.status === 'pending_approval').length, color: 'var(--warning)' },
    { label: 'Processing', value: invoices.filter((i) => i.status === 'processing' || i.status === 'uploaded').length, color: 'var(--primary)' },
    { label: 'Invalid', value: invoices.filter((i) => ['invalid', 'duplicate', 'rejected'].includes(i.status)).length, color: 'var(--danger)' },
  ].filter((s) => s.value > 0);

  return (
    <Page
      title="Business Analytics"
      subtitle="Spend trends, approval throughput and vendor concentration — computed from the live invoice ledger with Recharts."
      actions={<Link className="btn ghost" to="/admin/reports">Legacy analytics view →</Link>}
    >
      <Section title="Monthly spend (approved vs pending)">
        {months.length ? (
          <MonthlyBars
            months={months.map((m) => ({
              label: monthLabel(m),
              a: Math.round((approved[m] || 0) / 1000),
              p: Math.round((pending[m] || 0) / 1000),
            }))}
          />
        ) : <Empty>No invoice data yet — upload and process invoices to build analytics.</Empty>}
      </Section>

      <div className="grid g-2">
        <Section title="Status mix">
          {segs.length ? <StatusDonut segs={segs} /> : <Empty>No invoices yet.</Empty>}
        </Section>
        <Section title="Vendor concentration" sub="top vendors by approved spend">
          {vendors.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Vendor</th><th className="num">Approved</th><th className="num">Open</th></tr></thead>
                <tbody>
                  {vendors.slice(0, 8).map((v) => (
                    <tr key={v.vendor}>
                      <td><span className="cellmain">{v.vendor}</span></td>
                      <td className="num">{money0(v.approved)}</td>
                      <td className="num">{money0(v.open)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No vendor data yet.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
