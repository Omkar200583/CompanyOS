import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import IC from '../../components.jsx';
import { fmtDT } from '../../format.js';

/**
 * Header notification bell shared by the five application layouts. Loads the
 * real `/notifications` feed, shows the unread count, supports per-item
 * read and read-all, and links to the full notification center.
 */
export default function NotificationBell({ centerPath }) {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const unread = Number(state.unreadNotifications || 0);
  const items = (state.notifications || []).slice(0, 7);

  useEffect(() => {
    // Load once per mount; `actions` is a fresh object identity on every
    // store render, so it must not be a dependency here.
    actions.loadNotifications().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const sev = (n) =>
    n.severity === 'critical' ? 'b-invalid' : n.severity === 'warning' ? 'b-pending_approval' : 'b-approved';

  return (
    <div className="co-bell" ref={ref}>
      <button
        className="co-bell-btn"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        {IC.bell || IC.inbox}
        {unread > 0 && <span className="co-bell-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="co-menu co-bell-menu" role="dialog" aria-label="Notifications">
          <div className="co-menu-head">
            <b>Notifications</b>
            <button
              className="btn sm ghost"
              onClick={async () => {
                await actions.markAllNotificationsRead().catch(() => {});
              }}
            >
              Mark all read
            </button>
          </div>
          <div className="co-menu-body">
            {items.length ? (
              items.map((n) => (
                <div key={n.id} className={`co-bell-item${n.read ? ' read' : ''}`}>
                  <div className="co-bell-item-top">
                    <b>{n.title}</b>
                    <span className={`badge ${sev(n)}`}>{n.severity || 'info'}</span>
                  </div>
                  <div className="cellsub">{n.message}</div>
                  <div className="co-bell-item-foot">
                    <small>{fmtDT(n.createdAt)}</small>
                    {!n.read && (
                      <button className="btn sm ghost" onClick={() => actions.markNotificationRead(n.id).catch(() => {})}>
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="empty">{IC.bell || IC.inbox} No notifications.</div>
            )}
          </div>
          {centerPath && (
            <button
              className="co-menu-foot"
              onClick={() => {
                setOpen(false);
                navigate(centerPath);
              }}
            >
              Open notification center →
            </button>
          )}
        </div>
      )}
    </div>
  );
}
