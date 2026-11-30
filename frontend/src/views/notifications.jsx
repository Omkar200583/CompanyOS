import React, { useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { fmtDT } from '../format.js';

const SEVERITY_BADGE = {
  critical: 'b-invalid',
  warning: 'b-pending_approval',
  info: 'b-approved',
};

export function NotificationsView() {
  const { state, actions } = useStore();
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    actions.loadNotifications();
  }, []);

  const notifications = state.notifications || [];
  const unreadCount = state.unreadNotifications || 0;

  const handleRunScan = async () => {
    setScanning(true);
    try {
      const res = await actions.runNotificationScan();
      const s = res.summary || {};
      actions.toast(
        `Scanned ${s.scannedRequests ?? 0} request(s): ${s.missingDocAlerts ?? 0} missing-doc, ${s.slaWarningAlerts ?? 0} SLA warning, ${s.slaBreachAlerts ?? 0} SLA overdue alert(s)`,
      );
    } catch (err) {
      actions.toast(err.message || 'Scan failed');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Alerts & SLA Notification Center</h2>
          <p className="sub" style={{ margin: '4px 0 0' }}>
            Unread alerts: <b>{unreadCount}</b> · Total tracked events: <b>{notifications.length}</b>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn primary sm" disabled={scanning} onClick={handleRunScan}>
            {scanning ? 'Scanning…' : 'Run SLA & Document Scan'}
          </button>
          {unreadCount > 0 && (
            <button className="btn sm" onClick={() => actions.markAllNotificationsRead()}>
              Mark All Read
            </button>
          )}
        </div>
      </div>

      <div className="card">
        {notifications.length === 0 ? (
          <p className="sub" style={{ margin: 0 }}>
            No notifications yet. Run an SLA & Document scan or submit a service request to generate live alerts.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 14,
                  background: n.read ? 'transparent' : 'var(--bg-soft, rgba(0,0,0,0.03))',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'start',
                  gap: 12,
                }}
              >
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className={`badge ${SEVERITY_BADGE[n.severity] || 'b-uploaded'}`}>{n.severity.toUpperCase()}</span>
                    <span className="chip">{n.type}</span>
                    <b>{n.title}</b>
                  </div>
                  <p style={{ margin: 0, fontSize: 13 }}>{n.message}</p>
                  <small style={{ color: 'var(--muted)' }}>{fmtDT(n.createdAt)}</small>
                </div>
                {!n.read && (
                  <button className="btn sm" onClick={() => actions.markNotificationRead(n.id)}>
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
