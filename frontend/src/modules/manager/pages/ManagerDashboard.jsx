import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT, pendingApprovals } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatCard, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useTeam, useWorkQueue, useSla } from '../hooks/useManagerOps.js';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** MANAGER → Dashboard: department performance, team, SLA, escalations overview. */
export default function ManagerDashboard() {
  const { state } = useStore();
  const { items: team } = useTeam();
  const { items: queue } = useWorkQueue();
  const { sla, error: slaErr } = useSla();
  const requests = state.serviceRequests || [];
  const pending = pendingApprovals(state.approvals || []);
  const executions = state.executions || [];
  const activeExecs = executions.filter((e) => ['queued', 'running', 'waiting_for_input'].includes(e.status));
  const now = Date.now();
  const overdue = requests.filter(
    (r) => r.slaDueAt && new Date(r.slaDueAt).getTime() < now && isOpenStatus(r.processingStatus),
  );
  const completed = requests.filter((r) => r.processingStatus === 'COMPLETED');

  const byDomain = requests.reduce((acc, r) => {
    const d = r.requestedDomain || 'GENERAL';
    acc[d] = acc[d] || { total: 0, done: 0 };
    acc[d].total += 1;
    if (r.processingStatus === 'COMPLETED') acc[d].done += 1;
    return acc;
  }, {});
  const domains = Object.entries(byDomain).sort((a, b) => b[1].total - a[1].total).slice(0, 5);

  return (
    <Page
      title="Manager Control Center"
      subtitle={`${team.length} team member(s) · ${requests.length} engagement(s) · ${activeExecs.length} live workflow(s) · ${pending.length} approval(s) pending`}
      actions={
        <span className="co-actions-row">
          <Link className="btn primary" to="/manager/tasks">Assign work</Link>
          <Link className="btn ghost" to="/manager/escalations">Escalations</Link>
        </span>
      }
    >
      <div className="grid g-stats">
        <StatCard icon={IC.users} icBg="var(--primary-soft)" icColor="var(--primary)" val={team.length} label="Team members" />
        <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={pending.length} label="Pending approvals" />
        <StatCard icon={IC.checkSquare} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={queue.length} label="Awaiting expert sign-off" />
        <StatCard icon={IC.activity} icBg="var(--primary-soft)" icColor="var(--primary)" val={activeExecs.length} label="Live workflows" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={completed.length} label="Completed operations" />
        <StatCard icon={IC.clock} icBg="var(--danger-soft)" icColor="var(--danger)" val={overdue.length} label="SLA overdue" />
      </div>

      <div className="grid g-2">
        <Section title="SLA performance" sub="from /sla/compliance" right={<Link className="btn sm ghost" to="/manager/sla">Manage SLA →</Link>}>
          {slaErr ? (
            <div className="err-box show">⚠ {slaErr}</div>
          ) : sla ? (
            <div className="co-sla-grid">
              <div className="co-sla-cell"><b>{sla.slaCompliancePercent ?? '—'}%</b><small>Compliance</small></div>
              <div className="co-sla-cell"><b>{sla.breachedCount ?? 0}</b><small>Breached</small></div>
              <div className="co-sla-cell"><b>{sla.atRiskCount ?? 0}</b><small>At risk</small></div>
              <div className="co-sla-cell"><b>{sla.totalRequests ?? '—'}</b><small>Total requests</small></div>
            </div>
          ) : <Empty>Loading SLA data…</Empty>}
        </Section>

        <Section title="Department performance" sub="engagement throughput per vertical">
          {domains.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Department</th><th className="num">Engagements</th><th className="num">Completed</th></tr></thead>
                <tbody>
                  {domains.map(([d, v]) => (
                    <tr key={d}>
                      <td><span className="cellmain">{d}</span></td>
                      <td className="num">{v.total}</td>
                      <td className="num">{v.done}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No department engagements yet.</Empty>}
        </Section>
      </div>

      <div className="grid g-2">
        <Section title="Team" right={<Link className="btn sm ghost" to="/manager/team">Manage →</Link>}>
          {team.length ? team.slice(0, 6).map((u) => (
            <div key={u.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <span><b style={{ fontSize: 13 }}>{u.name}</b><span className="cellsub"> · {u.email}</span></span>
              <StatusBadge value={u.role} />
            </div>
          )) : <Empty>No team members visible for your role.</Empty>}
        </Section>
        <Section title="Live workflows" right={<Link className="btn sm ghost" to="/manager/operations">Monitor →</Link>}>
          {activeExecs.length ? activeExecs.slice(0, 5).map((e) => (
            <div key={e.executionId} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <code style={{ fontSize: 12 }}>{e.executionId?.slice(0, 14)}…</code>
              <StatusBadge value={e.status} />
            </div>
          )) : <Empty>No workflows running.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
