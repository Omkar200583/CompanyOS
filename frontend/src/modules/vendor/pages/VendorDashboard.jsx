import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT, money0 } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatCard, Empty, Unavailable } from '../../../shared/components/ui.jsx';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Dashboard: account status, work, deliverables, money, agreements. */
export default function VendorDashboard() {
  const { state } = useStore();
  const acct = useVendorAccount();
  const { profile, errors, assignments, agreements, deliverables, payments } = acct;
  const openWork = (assignments.items || []).filter((a) => !['COMPLETED', 'DONE'].includes(a.status || a.processingStatus));
  const pendingInvoices = (payments.items || []).filter((p) => (p.status || 'pending') !== 'paid');
  const earnings = (payments.items || []).reduce((t, p) => t + (p.amountPaise || p.amountRupees * 100 || 0) / 100, 0);
  const notifications = (state.notifications || []).slice(0, 5);

  const profileError = errors.profile;

  return (
    <Page
      title="Vendor Dashboard"
      subtitle={(profile && profile.name) || state.user?.name || 'Partner account'}
      actions={<Link className="btn primary" to="/vendor/work-orders">{IC.briefcase} Open work orders</Link>}
    >
      <div className="grid g-stats">
        <StatCard icon={IC.briefcase} icBg="var(--primary-soft)" icColor="var(--primary)" val={openWork.length} label="Active work orders" />
        <StatCard icon={IC.checkSquare} icBg="var(--warning-soft)" icColor="var(--warning)" val={(deliverables.items || []).length} label="Deliverables" />
        <StatCard icon={IC.list} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={(agreements.items || []).length} label="Agreements" />
        <StatCard icon={IC.card} icBg="var(--success-soft)" icColor="var(--success)" val={money0(earnings)} label="Recorded payments" />
        <StatCard icon={IC.bell || IC.chat} icBg="var(--primary-soft)" icColor="var(--primary)" val={state.unreadNotifications || 0} label="Unread alerts" />
      </div>

      {profileError && !profile && (
        <Unavailable
          error={profileError}
          hint="GET /vendor/profile is a documented backend dependency. Until the vendor routes are deployed, this portal shows the backend's real response — no vendor records are mocked."
        />
      )}

      <div className="grid g-2">
        <Section title="Pending deliverables & work" right={<Link className="btn sm ghost" to="/vendor/work-orders">All →</Link>}>
          {openWork.length ? openWork.slice(0, 5).map((a, i) => (
            <div key={a.id || a._id || i} style={{ padding: '6px 0' }}>
              <b style={{ fontSize: 13 }}>{a.title || a.taskName || 'Assignment'}</b>
              <div className="cellsub">{a.department || a.serviceDomain || ''} · due {fmtDT(a.dueAt || a.slaDueAt)}</div>
            </div>
          )) : <Empty>{errors.assignments ? errors.assignments : 'No open work orders right now.'}</Empty>}
        </Section>

        <Section title="Payment overview" right={<Link className="btn sm ghost" to="/vendor/payments">All →</Link>}>
          {pendingInvoices.length ? pendingInvoices.slice(0, 5).map((p, i) => (
            <div key={p.id || p._id || i} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <code style={{ fontSize: 12 }}>{p.invoiceNumber || p.reference || p.id || '—'}</code>
              <span><b>{money0((p.amountPaise || (p.amountRupees || 0) * 100) / 100)}</b> <span className="badge b-pending_approval">{p.status || 'pending'}</span></span>
            </div>
          )) : <Empty>{errors.payments ? errors.payments : 'No pending payments.'}</Empty>}
        </Section>
      </div>

      <div className="grid g-2">
        <Section title="Agreement status" right={<Link className="btn sm ghost" to="/vendor/agreements">All →</Link>}>
          {(agreements.items || []).length ? agreements.items.slice(0, 4).map((a, i) => (
            <div key={a.id || a._id || i} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <span className="cellmain">{a.title || a.name || 'Agreement'}</span>
              <span className="badge b-approved">{a.status || 'active'}</span>
            </div>
          )) : <Empty>{errors.agreements ? errors.agreements : 'No agreements on record.'}</Empty>}
        </Section>
        <Section title="Recent notifications" right={<Link className="btn sm ghost" to="/vendor/notifications">All →</Link>}>
          {notifications.length ? notifications.map((n) => (
            <div key={n.id} style={{ padding: '6px 0' }}>
              <b style={{ fontSize: 13 }}>{n.title}</b>
              <div className="cellsub">{fmtDT(n.createdAt)}</div>
            </div>
          )) : <Empty>No notifications.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
