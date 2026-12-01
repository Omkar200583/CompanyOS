import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import NotificationBell from '../../../shared/components/NotificationBell.jsx';
import ProfileMenu from '../../../shared/components/ProfileMenu.jsx';
import { crumbsFor } from '../../../shared/utilities/nav.js';
import { useCustomerBootstrap } from '../hooks/useCustomerOps.js';
import './../styles/customer.css';

/**
 * CUSTOMER application layout — the modern service portal shell. Owns its
 * own sidebar/header/navigation; shared only with no other application.
 */
const NAV = [
  {
    label: 'Portal',
    items: [
      ['/user/dashboard', 'Dashboard', IC.dashboard],
      ['/user/services', 'Service Catalog', IC.zap],
      ['/user/departments', 'Departments', IC.list],
      ['/user/orders', 'My Orders', IC.briefcase],
    ],
  },
  {
    label: 'Engagements',
    items: [
      ['/user/requests', 'Service Requests', IC.inbox],
      ['/user/documents', 'Documents', IC.file],
      ['/user/checkout', 'Checkout', IC.card],
    ],
  },
  {
    label: 'Billing',
    items: [
      ['/user/payments', 'Payments', IC.card],
      ['/user/invoices', 'Invoices', IC.receipt || IC.list],
    ],
  },
  {
    label: 'Assistance',
    items: [
      ['/user/assistant', 'AI Assistant', IC.chat],
      ['/user/notifications', 'Notifications', IC.bell || IC.inbox],
      ['/user/support', 'Support', IC.shield],
    ],
  },
  {
    label: 'Account',
    items: [
      ['/user/profile', 'Profile', IC.user],
      ['/user/settings', 'Business Settings', IC.settings],
    ],
  },
];

export default function CustomerLayout() {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useCustomerBootstrap();

  const crumbs = crumbsFor(NAV, loc.pathname, 'Customer');

  async function logout() {
    await actions.logout();
    navigate('/user/login', { replace: true });
  }

  return (
    <div className="co-app co-customer">
      <aside className={`co-side${open ? ' open' : ''}`} aria-label="Customer navigation">
        <div className="brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0D9488,#2563EB)' }}>{IC.briefcase}</span>
          <div>
            <b>CompanyOS Customer</b>
            <small>Modern service portal</small>
          </div>
        </div>
        <span className="co-app-badge">Customer application</span>
        <nav className="co-nav">
          {NAV.map((s) => (
            <React.Fragment key={s.label}>
              <div className="co-nav-label">{s.label}</div>
              {s.items.map(([path, label, icon]) => (
                <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
                  {icon}
                  {label}
                  {path === '/user/notifications' && Number(state.unreadNotifications || 0) > 0 && (
                    <span className="count">{state.unreadNotifications}</span>
                  )}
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
            <small>{state.company?.name || 'Your business'}</small>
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
          <button className="co-burger" aria-label="Open customer menu" onClick={() => setOpen(true)}>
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
            <NotificationBell centerPath="/user/notifications" />
            <ProfileMenu appBase="/user" appLabel="Customer" />
          </div>
        </header>
        <main className="co-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
