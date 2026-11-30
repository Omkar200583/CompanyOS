import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import { pendingApprovals } from '../../../format.js';
import NotificationBell from '../../../shared/components/NotificationBell.jsx';
import ProfileMenu from '../../../shared/components/ProfileMenu.jsx';
import { crumbsFor } from '../../../shared/utilities/nav.js';
import { useManagerBootstrap } from '../hooks/useManagerOps.js';
import '../styles/manager.css';

/**
 * MANAGER application layout — the operations & team control center shell.
 * Manager navigation only; no other role sees or uses this sidebar.
 */
const NAV = [
  {
    label: 'Control center',
    items: [
      ['/manager/dashboard', 'Dashboard', IC.dashboard],
      ['/manager/operations', 'Operations', IC.activity],
      ['/manager/service-requests', 'Service Requests', IC.inbox],
    ],
  },
  {
    label: 'Team',
    items: [
      ['/manager/team', 'Team Management', IC.users],
      ['/manager/employees', 'Employees', IC.user],
      ['/manager/tasks', 'Task Assignment', IC.checkSquare],
      ['/manager/deliverable-reviews', 'Deliverable Reviews', IC.file],
    ],
  },
  {
    label: 'Governance',
    items: [
      ['/manager/approvals', 'Approvals', IC.checkSquare],
      ['/manager/sla', 'SLA Management', IC.clock],
      ['/manager/escalations', 'Escalations', IC.shield],
      ['/manager/departments', 'Departments', IC.list],
      ['/manager/reports', 'Reports', IC.chart],
    ],
  },
  {
    label: 'Me',
    items: [
      ['/manager/notifications', 'Notifications', IC.bell || IC.inbox],
      ['/manager/profile', 'Profile', IC.user],
      ['/manager/settings', 'Settings', IC.settings],
    ],
  },
];

export default function ManagerLayout() {
  const { state, actions, refreshAll } = useStore();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useManagerBootstrap();

  const crumbs = crumbsFor(NAV, loc.pathname, 'Manager');
  const unread = Number(state.unreadNotifications || 0);
  const pending = pendingApprovals(state.approvals || []).length;

  async function logout() {
    await actions.logout();
    navigate('/manager/login', { replace: true });
  }

  return (
    <div className="co-app co-manager">
      <aside className={`co-side${open ? ' open' : ''}`} aria-label="Manager navigation">
        <div className="brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#7C3AED,#2563EB)' }}>{IC.activity}</span>
          <div>
            <b>CompanyOS Manager</b>
            <small>Operations control center</small>
          </div>
        </div>
        <span className="co-app-badge">Manager application</span>
        <nav className="co-nav">
          {NAV.map((s) => (
            <React.Fragment key={s.label}>
              <div className="co-nav-label">{s.label}</div>
              {s.items.map(([path, label, icon]) => (
                <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
                  {icon}
                  {label}
                  {path === '/manager/approvals' && pending > 0 && <span className="count">{pending}</span>}
                  {path === '/manager/notifications' && unread > 0 && <span className="count">{unread}</span>}
                </NavLink>
              ))}
            </React.Fragment>
          ))}
        </nav>
        <div className="co-side-foot">
          <span className="avatar">
            {((state.user && state.user.name) || '?').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase()}
          </span>
          <div className="who">
            <b>{(state.user && state.user.name) || '—'}</b>
            <small>{state.user?.role} · {state.company?.name || 'Firm'}</small>
          </div>
          <button className="icon-btn co-side-out" title="Toggle dark / light" aria-label="Toggle theme"
            onClick={() => actions.setTheme(state.ui.theme === 'dark' ? 'light' : 'dark')}>
            {state.ui.theme === 'dark' ? IC.sun : IC.moon}
          </button>
          <button className="co-side-out" title="Sign out" aria-label="Sign out" onClick={logout}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ width: 16, height: 16 }}>
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
          </button>
        </div>
      </aside>
      <div className={`co-backdrop${open ? ' show' : ''}`} onClick={() => setOpen(false)} />

      <div className="co-main">
        <header className="co-top">
          <button className="co-burger" aria-label="Open manager menu" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ width: 20, height: 20 }}>
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
          <nav className="co-crumb" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="trail">
                {i > 0 && <span className="sep"> / </span>}
                {i === crumbs.length - 1 ? <b>{c}</b> : c}
              </span>
            ))}
          </nav>
          <div className="co-top-right">
            <span className="co-live"><span className="dot" /> LIVE API</span>
            <button className="icon-btn" title="Refresh data" aria-label="Refresh manager data"
              style={{ color: 'var(--muted)', border: '1px solid var(--border)', background: 'var(--surface)' }}
              onClick={() => refreshAll()}>
              {IC.refresh}
            </button>
            <NotificationBell centerPath="/manager/notifications" />
            <ProfileMenu appBase="/manager" appLabel="Manager" />
          </div>
        </header>
        <main className="co-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
