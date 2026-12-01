import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtD } from '../../../format.js';
import { Page, Section, Empty, Loading, Toolbar, SearchInput, StatusBadge } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import { useTeam, useWorkQueue } from '../hooks/useManagerOps.js';
import { useStore } from '../../../store.jsx';

/**
 * MANAGER → Team Management & Employee views. Role/status edits go through
 * PATCH /users and require backend permission — managers see the real
 * backend response when a change is outside their authority.
 */
export function ManagerTeamPage() {
  const { items: team, error, loading, reload } = useTeam();
  const [q, setQ] = useState('');
  const filtered = team.filter((u) => matchesQuery(u, q, ['name', 'email', 'role']));

  return (
    <Page
      title="Team Management"
      subtitle="Everyone in the firm your role can see. Managers review workload here; role changes are enforced by backend permissions."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Team members" sub={`${filtered.length} member(s) · live /users`}>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search name, email or role…" />
        </Toolbar>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !team.length ? (
          <Loading />
        ) : filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
              <tbody>
                {filtered.map((u) => (
                  <tr key={u.id}>
                    <td><span className="cellmain">{u.name}</span><span className="cellsub" style={{ display: 'block' }}>{u.email}</span></td>
                    <td><StatusBadge value={u.role} /></td>
                    <td>{u.isActive ? <span className="badge b-approved">Active</span> : <span className="badge b-invalid">Disabled</span>}</td>
                    <td>{fmtD(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No team members visible for your role.</Empty>}
        <div style={{ marginTop: 10 }}>
          <Link className="btn sm ghost" to="/manager/employees">Legacy team manager →</Link>
        </div>
      </Section>
    </Page>
  );
}

export function ManagerEmployeesPage() {
  const { items: team, loading } = useTeam();
  const { items: queue } = useWorkQueue();
  const staff = team.filter((u) => ['accountant', 'reviewer', 'EXPERT_REVIEWER'].includes(u.role));

  return (
    <Page
      title="Employees"
      subtitle="Executors in your department and the work currently sitting in the expert queue."
    >
      <Section title="Employee workload context" sub="expert queue items per engagement (live /workbench/queue)">
        {loading && !staff.length ? (
          <Loading />
        ) : staff.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Employee</th><th>Role</th><th>Status</th></tr></thead>
              <tbody>
                {staff.map((u) => (
                  <tr key={u.id}>
                    <td><span className="cellmain">{u.name}</span><span className="cellsub" style={{ display: 'block' }}>{u.email}</span></td>
                    <td><StatusBadge value={u.role} /></td>
                    <td>{u.isActive ? <span className="badge b-approved">Active</span> : <span className="badge b-invalid">Disabled</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No employee accounts visible for your role.</Empty>}
      </Section>

      <Section title="Work in the expert queue" sub={`${(queue || []).length} item(s)`}>
        {(queue || []).length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Engagement</th><th>Client</th><th>SLA due</th></tr></thead>
              <tbody>
                {queue.map((item) => {
                  const sr = item.serviceRequest || item;
                  return (
                    <tr key={sr.id || item.serviceRequestId}>
                      <td><span className="cellmain">{sr.title}</span></td>
                      <td>{item.clientCompany?.name || sr.clientCompanyId || '—'}</td>
                      <td>{fmtD(sr.slaDueAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>No items in the expert queue.</Empty>}
      </Section>
    </Page>
  );
}
