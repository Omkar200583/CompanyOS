import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT, pendingApprovals } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatusBadge, Empty, StatCard } from '../../../shared/components/ui.jsx';
import { isInFlight, isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** Admin → Operations: cross-company operational monitor (SLA alerts, queue, approvals). */
export default function AdminOperationsPage() {
  const { state } = useStore();
  const notifications = state.notifications || [];
  const requests = state.serviceRequests || [];
  const approvals = state.approvals || [];
  const pending = pendingApprovals(approvals);
  const now = Date.now();
  const overdue = requests.filter(
    (r) => r.slaDueAt && new Date(r.slaDueAt).getTime() < now && isOpenStatus(r.processingStatus),
  );
  const inFlight = requests.filter((r) => isInFlight(r.processingStatus));

  return (
    <Page
      title="Operations Monitor"
      subtitle="Company-wide operational health: SLA breaches, in-flight engagements, pending human decisions and the live alert feed."
      actions={<Link className="btn ghost" to="/admin/workflows">Client value & operations tools →</Link>}
    >
      <div className="grid g-stats">
        <StatCard icon={IC.activity} icBg="var(--primary-soft)" icColor="var(--primary)" val={inFlight.length} label="In-flight engagements" />
        <StatCard icon={IC.clock} icBg="var(--danger-soft)" icColor="var(--danger)" val={overdue.length} label="SLA overdue" />
        <StatCard icon={IC.checkSquare} icBg="var(--warning-soft)" icColor="var(--warning)" val={pending.length} label="Approvals pending" />
        <StatCard icon={IC.bell || IC.inbox} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={state.unreadNotifications || 0} label="Unread alerts" />
      </div>

      <div className="grid g-2">
        <Section title="SLA overdue engagements" sub="requests past their promised due date">
          {overdue.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Request</th><th>Domain</th><th>Due</th></tr></thead>
                <tbody>
                  {overdue.slice(0, 10).map((r) => (
                    <tr key={r.id}>
                      <td><span className="cellmain">{r.title}</span></td>
                      <td><span className="chip">{r.requestedDomain}</span></td>
                      <td><span className="badge b-invalid">{fmtDT(r.slaDueAt)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>Nothing overdue — SLA posture is clean.</Empty>}
        </Section>

        <Section title="Latest alerts" sub="live /notifications" right={<Link className="btn sm ghost" to="/admin/audit-logs">Center →</Link>}>
          {notifications.length ? (
            <div style={{ display: 'grid', gap: 8 }}>
              {notifications.slice(0, 8).map((n) => (
                <div key={n.id}>
                  <span><b style={{ fontSize: 13 }}>{n.title}</b> <StatusBadge value={n.severity || 'info'} /></span>
                  <div className="cellsub">{n.message} · {fmtDT(n.createdAt)}</div>
                </div>
              ))}
            </div>
          ) : <Empty>No alerts. Run a notification scan from the legacy Alerts & SLA center.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
