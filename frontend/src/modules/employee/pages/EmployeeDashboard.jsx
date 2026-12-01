import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatCard, Empty } from '../../../shared/components/ui.jsx';
import { useEmployeeQueue } from '../hooks/useEmployeeOps.js';
import { isInFlight, isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** EMPLOYEE → Dashboard: assigned work, sign-off queue, deadlines and department info. */
export default function EmployeeDashboard() {
  const { state } = useStore();
  const { items: queue } = useEmployeeQueue();
  const requests = state.serviceRequests || [];
  const myOpen = requests.filter((r) => isInFlight(r.processingStatus));
  const done = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const now = Date.now();
  const deadlines = [...requests]
    .filter((r) => r.slaDueAt && isOpenStatus(r.processingStatus))
    .sort((a, b) => new Date(a.slaDueAt) - new Date(b.slaDueAt));
  const overdue = deadlines.filter((r) => new Date(r.slaDueAt).getTime() < now);

  return (
    <Page
      title={`Good to see you, ${(state.user?.name || '').split(' ')[0] || 'there'}`}
      subtitle={`${state.user?.role} · ${myOpen.length} open engagement(s) · ${queue.length} awaiting sign-off · ${overdue.length} overdue`}
      actions={<Link className="btn primary" to="/employee/tasks">{IC.inbox} Open my tasks</Link>}
    >
      <div className="grid g-stats">
        <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={myOpen.length} label="Open engagements" />
        <StatCard icon={IC.checkSquare} icBg="var(--primary-soft)" icColor="var(--primary)" val={queue.length} label="Awaiting my sign-off" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={done.length} label="Completed" />
        <StatCard icon={IC.clock} icBg="var(--danger-soft)" icColor="var(--danger)" val={overdue.length} label="Overdue SLA" />
      </div>

      <div className="grid g-2">
        <Section title="Upcoming deadlines" right={<Link className="btn sm ghost" to="/employee/tasks">All tasks →</Link>}>
          {deadlines.length ? deadlines.slice(0, 5).map((r) => {
            const late = new Date(r.slaDueAt).getTime() < now;
            return (
              <div key={r.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0', gap: 8 }}>
                <Link to={`/employee/tasks/${r.id}`} style={{ minWidth: 0, color: 'var(--text)' }}>
                  <b style={{ fontSize: 13 }}>{r.title}</b>
                  <span className="cellsub" style={{ display: 'block' }}>{r.requestedDomain}</span>
                </Link>
                <span className={`badge ${late ? 'b-invalid' : 'b-uploaded'}`}>{fmtDT(r.slaDueAt)}</span>
              </div>
            );
          }) : <Empty>No deadlines on the horizon.</Empty>}
        </Section>

        <Section title="Department information" sub="your department's live catalog coverage">
          <div className="flex" style={{ gap: 6, flexWrap: 'wrap' }}>
            {[...new Set(requests.map((r) => r.requestedDomain).filter(Boolean))].slice(0, 8).map((d) => (
              <span className="tag" key={d}>{d}</span>
            ))}
          </div>
          {!requests.length && <Empty>No department engagements assigned yet.</Empty>}
          <div style={{ marginTop: 10 }}>
            <Link className="btn sm ghost" to="/employee/department">Open department workspace →</Link>
          </div>
        </Section>
      </div>

      <Section title="AI assistance" sub="scoped to your permissions">
        <p style={{ marginTop: 0, fontSize: 13.5 }}>
          Ask the assistant about your assigned work, a deliverable's status or department processes. It connects to the
          backend AI workflow; when that route is offline it answers from real workspace data, clearly labelled.
        </p>
        <div className="flex" style={{ gap: 8 }}>
          <Link className="btn" to="/employee/tasks">Open legacy workbench</Link>
          <Link className="btn" to="/employee/submissions">Full-page assistant</Link>
        </div>
      </Section>
    </Page>
  );
}
