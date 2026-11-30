import React from 'react';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';

/** VENDOR → Notifications: partner alerts (work orders, payments, renewals). */
export default function VendorNotificationsPage() {
  const { state, actions } = useStore();
  const items = state.notifications || [];

  return (
    <Page
      title="Notifications"
      subtitle="Work assignments, payment runs and agreement renewals relevant to your vendor account."
      actions={<button className="btn primary" onClick={() => actions.markAllNotificationsRead().catch(() => {})}>Mark all read</button>}
    >
      <Section title="Alert feed" sub={`${items.length} notification(s) · ${state.unreadNotifications || 0} unread`}>
        {items.length ? (
          <div style={{ display: 'grid', gap: 10 }}>
            {items.map((n) => (
              <div key={n.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px', opacity: n.read ? 0.65 : 1 }}>
                <div className="flex" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13.5 }}>{n.title}</b>
                  <span className="flex" style={{ gap: 6 }}>
                    <StatusBadge value={n.severity || 'info'} />
                    {!n.read && <button className="btn sm ghost" onClick={() => actions.markNotificationRead(n.id).catch(() => {})}>Mark read</button>}
                  </span>
                </div>
                <div className="cellsub" style={{ marginTop: 3 }}>{n.message}</div>
                <div className="cellsub" style={{ marginTop: 3, fontSize: 11 }}>{fmtDT(n.createdAt)}</div>
              </div>
            ))}
          </div>
        ) : <Empty>No notifications for your vendor account.</Empty>}
      </Section>
    </Page>
  );
}
