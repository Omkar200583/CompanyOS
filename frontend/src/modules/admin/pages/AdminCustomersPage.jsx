import React from 'react';
import { Link } from 'react-router-dom';
import { Page, Section, StatusBadge, Empty, Loading } from '../../../shared/components/ui.jsx';
import { fmtDT } from '../../../format.js';
import { useAdminClients } from '../hooks/useAdminOps.js';
import { useStore } from '../../../store.jsx';

/** Admin → Customer Management: onboarded client tenants and their plans. */
export default function AdminCustomersPage() {
  const { items: clients, error, loading, reload } = useAdminClients();
  const { state } = useStore();
  const subscriptions = state.clientSubscriptions || [];

  const subsByClient = subscriptions.reduce((acc, s) => {
    const key = s.clientCompanyId || s.companyId || 'unknown';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  return (
    <Page
      title="Customer Management"
      subtitle="Client organizations served by the firm, with their active service plans. Onboarding runs through the existing engagements flow."
      actions={<button className="btn primary" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Client organizations" sub={`${clients.length} tenants · live /clients`}>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !clients.length ? (
          <Loading />
        ) : clients.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Organization</th><th>Tenant</th><th>GSTIN</th><th>Currency</th><th className="num">Plans</th><th>Created</th></tr></thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td><span className="cellmain">{c.name}</span></td>
                    <td>{c.tenantType || 'client'}</td>
                    <td><code>{c.gstin || '—'}</code></td>
                    <td>{c.currency || 'INR'}</td>
                    <td className="num">{subsByClient[c.id] || 0}</td>
                    <td>{fmtDT(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No client organizations yet — onboard the first one from Client Engagements.</Empty>
        )}
        <div style={{ marginTop: 12 }}>
          <Link className="btn primary" to="/admin/services">Onboard a client →</Link>
        </div>
      </Section>

      <Section title="Active subscriptions across customers" sub="live /subscriptions">
        {subscriptions.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Service</th><th>Status</th><th>Client</th></tr></thead>
              <tbody>
                {subscriptions.map((s) => (
                  <tr key={s.id}>
                    <td><span className="cellmain">{s.serviceName || s.serviceId}</span></td>
                    <td><StatusBadge value={s.status} /></td>
                    <td>{clients.find((c) => c.id === (s.clientCompanyId || s.companyId))?.name || s.clientCompanyId || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No subscriptions recorded yet.</Empty>}
      </Section>
    </Page>
  );
}
