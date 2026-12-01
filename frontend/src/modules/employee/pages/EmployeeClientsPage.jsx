import React from 'react';
import { fmtDT, money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';

/** EMPLOYEE → Assigned Clients: the client tenants behind your engagements. */
export default function EmployeeClientsPage() {
  const { state } = useStore();
  const clients = state.firmClients || [];
  const requests = state.serviceRequests || [];
  const byClient = requests.reduce((acc, r) => {
    const k = r.clientCompanyId || 'unassigned';
    (acc[k] = acc[k] || []).push(r);
    return acc;
  }, {});

  return (
    <Page
      title="Assigned Clients"
      subtitle="Client organizations whose engagements flow through your department. The /clients list is firm-visible; engagement counts come from live requests."
    >
      <Section title="Client organizations" sub={`${clients.length} tenant(s) · live /clients`}>
        {clients.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Organization</th><th>GSTIN</th><th className="num">Engagements</th><th>Latest activity</th></tr></thead>
              <tbody>
                {clients.map((c) => {
                  const list = byClient[c.id] || [];
                  const latest = list[0];
                  return (
                    <tr key={c.id}>
                      <td><span className="cellmain">{c.name}</span></td>
                      <td><code>{c.gstin || '—'}</code></td>
                      <td className="num">{list.length}</td>
                      <td>{latest ? `${latest.title} · ${fmtDT(latest.createdAt)}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            No client list available — the /clients endpoint may be restricted for your role, or no clients are
            onboarded yet. The error, if any, is the backend's own.
          </Empty>
        )}
      </Section>
    </Page>
  );
}
