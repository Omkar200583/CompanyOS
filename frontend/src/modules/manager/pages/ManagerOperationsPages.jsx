import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Toolbar, SearchInput, StatusBadge, StatCard } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import IC from '../../../components.jsx';

/**
 * MANAGER → Operations & Service Requests: full engagement board with
 * filters, plus workflow execution monitoring.
 */
export function ManagerOperationsPage() {
  const { state } = useStore();
  const requests = state.serviceRequests || [];
  const executions = state.executions || [];
  const active = executions.filter((e) => ['queued', 'running', 'waiting_for_input'].includes(e.status));
  const byDomain = requests.reduce((acc, r) => {
    const d = r.requestedDomain || 'GENERAL';
    acc[d] = (acc[d] || 0) + 1;
    return acc;
  }, {});

  return (
    <Page
      title="Operations Management"
      subtitle="Department workload distribution and live AI workflow executions across the firm."
      actions={<Link className="btn ghost" to="/manager/operations">Phase-3 ops tools →</Link>}
    >
      <div className="grid g-stats">
        <StatCard icon={IC.inbox} icBg="var(--primary-soft)" icColor="var(--primary)" val={requests.length} label="Total engagements" />
        <StatCard icon={IC.activity} icBg="var(--warning-soft)" icColor="var(--warning)" val={active.length} label="Live workflows" />
        <StatCard icon={IC.list} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={Object.keys(byDomain).length} label="Active departments" />
      </div>

      <div className="grid g-2">
        <Section title="Workload by department">
          {Object.keys(byDomain).length ? (
            <div className="flex" style={{ gap: 8, flexWrap: 'wrap' }}>
              {Object.entries(byDomain).map(([d, n]) => <span className="tag" key={d}>{d} · {n}</span>)}
            </div>
          ) : <Empty>No engagements yet.</Empty>}
        </Section>
        <Section title="Live executions" sub="click through to the execution trace">
          {active.length ? active.slice(0, 6).map((e) => (
            <div key={e.executionId} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <code style={{ fontSize: 12 }}>{e.executionId?.slice(0, 16)}…</code>
              <span className="flex" style={{ gap: 6 }}>
                <StatusBadge value={e.status} />
                <Link className="btn sm ghost" to="/manager/operations">Trace</Link>
              </span>
            </div>
          )) : <Empty>No workflows running right now.</Empty>}
        </Section>
      </div>
    </Page>
  );
}

export function ManagerServiceRequestsPage() {
  const { state } = useStore();
  const requests = state.serviceRequests || [];
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const statuses = [...new Set(requests.map((r) => r.processingStatus).filter(Boolean))];

  const list = requests
    .filter((r) => !status || r.processingStatus === status)
    .filter((r) => matchesQuery(r, q, ['title', 'requestedDomain', 'clientCompanyId']));

  return (
    <Page
      title="Service Requests"
      subtitle="Every engagement in the tenant with live status, department and SLA tracking."
    >
      <Section
        title="Engagement board"
        sub={`${list.length} of ${requests.length} requests`}
        right={
          <Toolbar>
            <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
              <option value="">All statuses</option>
              {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <SearchInput value={q} onChange={setQ} placeholder="Search title or client…" />
          </Toolbar>
        }
      >
        {list.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Request</th><th>Client</th><th>Department</th><th>Status</th><th>SLA due</th><th>Updated</th></tr></thead>
              <tbody>
                {list.slice(0, 40).map((r) => (
                  <tr key={r.id}>
                    <td><span className="cellmain">{r.title}</span></td>
                    <td>{r.clientCompanyName || r.clientCompanyId || '—'}</td>
                    <td><span className="chip">{r.requestedDomain}</span></td>
                    <td><StatusBadge value={r.processingStatus} /></td>
                    <td>{fmtDT(r.slaDueAt)}</td>
                    <td>{fmtDT(r.updatedAt || r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No service requests match.</Empty>}
      </Section>
    </Page>
  );
}
