import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import { pendingApprovals } from '../../../format.js';
import NotificationBell from '../../../shared/components/NotificationBell.jsx';
import ProfileMenu from '../../../shared/components/ProfileMenu.jsx';
import { crumbsFor } from '../../../shared/utilities/nav.js';
import { useAdminBootstrap, usePendingAccessCount } from '../hooks/useAdminOps.js';

import '../styles/admin.css';

/**
 * ADMIN application layout — the enterprise command center shell. This
 * sidebar and header belong to the Admin application only; no other role
 * ever renders this navigation.
 */
const NAV = [
  {
    label: 'Command center',
    items: [
      ['/admin/dashboard', 'Dashboard', IC.dashboard],
      ['/admin/operations', 'Operations', IC.activity],
      ['/admin/ai-agents', 'AI Agents', IC.cpu],
      ['/admin/workflows', 'Workflows', IC.play],
    ],
  },
  {
    label: 'People',
    items: [
      ['/admin/access-requests', 'Access Requests', IC.checkSquare],
      ['/admin/users', 'User Management', IC.users],
      ['/admin/customers', 'Customers', IC.building],
      ['/admin/employees', 'Employees', IC.user],
      ['/admin/managers', 'Managers', IC.users],
      ['/admin/vendors', 'Vendors', IC.briefcase],
    ],
  },
  {
    label: 'Business',
    items: [
      ['/admin/departments', 'Departments', IC.list],
      ['/admin/services', 'Service Catalog', IC.zap],
      ['/admin/approvals', 'Approvals', IC.checkSquare],
      ['/admin/finance', 'Finance', IC.chart],
      ['/admin/payments', 'Payments', IC.card],
      ['/admin/invoices', 'Invoices', IC.inbox],
    ],
  },
  {
    label: 'Governance',
    items: [
      ['/admin/compliance', 'Compliance', IC.shield],
      ['/admin/analytics', 'Analytics', IC.chart],
      ['/admin/reports', 'Reports', IC.file],
      ['/admin/audit-logs', 'Audit Logs', IC.list],
      ['/admin/settings', 'Company Settings', IC.settings],
    ],
  },
];

export default function AdminLayout() {
  const { state, actions, refreshAll } = useStore();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useAdminBootstrap();

  const role = state.user?.role || 'admin';
  const pending = pendingApprovals(state.approvals || []).length;
  const unread = Number(state.unreadNotifications || 0);
  const accessPending = usePendingAccessCount(loc.pathname);
  const crumbs = crumbsFor(NAV, loc.pathname, 'Admin');

  async function logout() {
    await actions.logout();
    navigate('/admin/login', { replace: true });
  }

  return (
    <div className="co-app co-admin">
      <aside className={`co-side${open ? ' open' : ''}`} aria-label="Admin navigation">
        <div className="brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)' }}>{IC.shield}</span>
          <div>
            <b>CompanyOS Admin</b>
            <small>Enterprise command center</small>
          </div>
        </div>
        <span className="co-app-badge">Admin application</span>
        <nav className="co-nav">
          {NAV.map((s) => (
            <React.Fragment key={s.label}>
              <div className="co-nav-label">{s.label}</div>
              {s.items.map(([path, label, icon]) => (
                <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
                  {icon}
                  {label}
                  {path === '/admin/access-requests' && accessPending > 0 && <span className="count">{accessPending}</span>}
                  {path === '/admin/approvals' && pending > 0 && <span className="count">{pending}</span>}
                  {path === '/admin/operations' && unread > 0 && <span className="count">{unread}</span>}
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
            <small>{role} · {state.company?.name || 'Firm'}</small>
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
          <button className="co-burger" aria-label="Open admin menu" onClick={() => setOpen(true)}>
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
            <button className="icon-btn" title="Refresh data" aria-label="Refresh admin data"
              style={{ color: 'var(--muted)', border: '1px solid var(--border)', background: 'var(--surface)' }}
              onClick={() => refreshAll()}>
              {IC.refresh}
            </button>
            <NotificationBell centerPath="/admin/operations" />
            <ProfileMenu appBase="/admin" appLabel="Admin" />
          </div>
        </header>
        <main className="co-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
