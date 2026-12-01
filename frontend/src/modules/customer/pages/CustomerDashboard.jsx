import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { money0, fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatCard, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

const REQ_BADGE = {
  DRAFT: 'b-uploaded', DOCS_PENDING: 'b-pending_approval', IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval', COMPLETED: 'b-completed', REJECTED: 'b-invalid', FAILED: 'b-invalid',
};

/**
 * CUSTOMER application dashboard — welcome, service progress, billing
 * position, documents and latest alerts, all from the live client data.
 */
export default function CustomerDashboard() {
  const { state } = useStore();
  const catalog = state.serviceCatalog || [];
  const subscriptions = state.clientSubscriptions || [];
  const requests = state.serviceRequests || [];
  const ledger = state.billingLedger || [];
  const notifications = (state.notifications || []).slice(0, 5);
  const openReqs = requests.filter((r) => isOpenStatus(r.processingStatus));
  const completed = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const unpaid = ledger.filter((e) => e.status === 'PENDING' || e.status === 'OVERDUE');
  const docs = requests.flatMap((sr) => (sr.inputDocuments || []).map((d) => ({ ...d, req: sr })));

  return (
    <Page
      title={`Welcome back, ${(state.user?.name || '').split(' ')[0] || 'there'}`}
      subtitle={`${state.company?.name || 'Your business'} · ${subscriptions.length} active plan${subscriptions.length === 1 ? '' : 's'} · ${catalog.length} services available in the catalog`}
      actions={
        <span className="co-actions-row">
          <Link className="btn primary" to="/user/services">{IC.zap} Browse services</Link>
          <Link className="btn ghost" to="/user/requests">Track requests</Link>
        </span>
      }
    >
      <div className="grid g-stats">
        <StatCard icon={IC.briefcase} icBg="var(--primary-soft)" icColor="var(--primary)" val={subscriptions.length} label="Active subscriptions" />
        <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={openReqs.length} label="Open requests" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={completed.length} label="Completed services" />
        <StatCard icon={IC.card} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={unpaid.length} label="Pending payments" />
        <StatCard icon={IC.file} icBg="var(--primary-soft)" icColor="var(--primary)" val={docs.length} label="Documents on file" />
        <StatCard icon={IC.bell || IC.chat} icBg="var(--warning-soft)" icColor="var(--warning)" val={state.unreadNotifications || 0} label="Unread alerts" />
      </div>

      <div className="grid g-2">
        <Section title="Service progress" sub="your engagements in the AI workflow" right={<Link className="btn sm ghost" to="/user/requests">All →</Link>}>
          {openReqs.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Request</th><th>Status</th><th>SLA due</th></tr></thead>
                <tbody>
                  {openReqs.slice(0, 6).map((r, i) => (
                    <tr key={r.id ?? r._id ?? i}>
                      <td>
                        <Link to={`/user/requests/${r.id}`} className="cellmain" style={{ color: 'var(--text)' }}>{r.title}</Link>
                        <span className="cellsub" style={{ display: 'block' }}>{r.requestedDomain}</span>
                      </td>
                      <td><span className={`badge ${REQ_BADGE[r.processingStatus] || 'b-uploaded'}`}>{r.processingStatus}</span></td>
                      <td>{fmtDT(r.slaDueAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No open requests — start one from the Service Catalog.</Empty>}
        </Section>

        <Section title="Active plans" sub="your subscriptions" right={<Link className="btn sm ghost" to="/user/orders">Orders →</Link>}>
          {subscriptions.length ? subscriptions.map((s, i) => (
            <div key={s.id ?? s._id ?? i} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <span className="cellmain">{s.serviceName || s.serviceId}</span>
              <StatusBadge value={s.status} />
            </div>
          )) : <Empty>No subscriptions yet — browse the catalog to subscribe.</Empty>}
        </Section>
      </div>

      <div className="grid g-2">
        <Section title="Recent invoices" sub="billing ledger" right={<Link className="btn sm ghost" to="/user/invoices">All →</Link>}>
          {ledger.length ? ledger.slice(0, 5).map((e, i) => (
            <div key={e.id ?? e._id ?? i} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <span>
                <span className="cellmain">{e.serviceName || e.serviceId || 'Subscription'}</span>
                <span className="cellsub" style={{ display: 'block' }}>{e.periodLabel || e.period || ''}</span>
              </span>
              <span><b>{money0(e.amountRupees)}</b> <StatusBadge value={e.status} /></span>
            </div>
          )) : <Empty>No invoices yet.</Empty>}
        </Section>

        <Section title="Latest notifications" right={<Link className="btn sm ghost" to="/user/notifications">All →</Link>}>
          {notifications.length ? notifications.map((n, i) => (
            <div key={n.id ?? n._id ?? i} style={{ padding: '6px 0' }}>
              <b style={{ fontSize: 13 }}>{n.title}</b>
              <div className="cellsub">{fmtDT(n.createdAt)}</div>
            </div>
          )) : <Empty>No notifications.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
