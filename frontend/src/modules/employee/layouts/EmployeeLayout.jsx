import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import NotificationBell from '../../../shared/components/NotificationBell.jsx';
import ProfileMenu from '../../../shared/components/ProfileMenu.jsx';
import { crumbsFor } from '../../../shared/utilities/nav.js';
import { useEmployeeBootstrap } from '../hooks/useEmployeeOps.js';
import '../styles/employee.css';

/**
 * EMPLOYEE application layout — the productivity & task workspace shell.
 * This navigation belongs to the Employee application only.
 */
const NAV = [
  {
    label: 'My work',
    items: [
      ['/employee/dashboard', 'Dashboard', IC.dashboard],
      ['/employee/tasks', 'My Tasks', IC.inbox],
      ['/employee/projects', 'Projects', IC.briefcase],
      ['/employee/clients', 'Assigned Clients', IC.building],
    ],
  },
  {
    label: 'Execution',
    items: [
      ['/employee/verification', 'Document Verification', IC.shield],
      ['/employee/submissions', 'Work Submissions', IC.upload],
      ['/employee/department', 'Department Workspace', IC.list],
    ],
  },
  {
    label: 'Me',
    items: [
      ['/employee/notifications', 'Notifications', IC.bell || IC.inbox],
      ['/employee/performance', 'Performance', IC.chart],
      ['/employee/profile', 'Profile', IC.user],
      ['/employee/settings', 'Settings', IC.settings],
    ],
  },
];

export default function EmployeeLayout() {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useEmployeeBootstrap();

  const crumbs = crumbsFor(NAV, loc.pathname, 'Employee');
  const unread = Number(state.unreadNotifications || 0);

  async function logout() {
    await actions.logout();
    navigate('/employee/login', { replace: true });
  }

  return (
    <div className="co-app co-employee">
      <aside className={`co-side${open ? ' open' : ''}`} aria-label="Employee navigation">
        <div className="brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#D97706,#DC2626)' }}>{IC.checkSquare}</span>
          <div>
            <b>CompanyOS Employee</b>
            <small>Productivity workspace</small>
          </div>
        </div>
        <span className="co-app-badge">Employee application</span>
        <nav className="co-nav">
          {NAV.map((s) => (
            <React.Fragment key={s.label}>
              <div className="co-nav-label">{s.label}</div>
              {s.items.map(([path, label, icon]) => (
                <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
                  {icon}
                  {label}
                  {path === '/employee/notifications' && unread > 0 && <span className="count">{unread}</span>}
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
          <button className="co-burger" aria-label="Open employee menu" onClick={() => setOpen(true)}>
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
            <NotificationBell centerPath="/employee/notifications" />
            <ProfileMenu appBase="/employee" appLabel="Employee" />
          </div>
        </header>
        <main className="co-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
