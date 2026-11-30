import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import IC from '../../../components.jsx';
import NotificationBell from '../../../shared/components/NotificationBell.jsx';
import ProfileMenu from '../../../shared/components/ProfileMenu.jsx';
import { crumbsFor } from '../../../shared/utilities/nav.js';
import { useVendorBootstrap } from '../hooks/useVendorOps.js';
import '../styles/vendor.css';

/**
 * VENDOR application layout — the professional partner portal shell.
 * Vendors only ever see their own authorized records; this navigation is
 * exclusive to the Vendor application.
 */
const NAV = [
  {
    label: 'Partner portal',
    items: [
      ['/vendor/dashboard', 'Dashboard', IC.dashboard],
      ['/vendor/agreements', 'Agreements', IC.file],
      ['/vendor/work-orders', 'Work Orders', IC.briefcase],
      ['/vendor/deliverables', 'Deliverables', IC.checkSquare],
    ],
  },
  {
    label: 'Documents & money',
    items: [
      ['/vendor/documents', 'Documents', IC.upload],
      ['/vendor/invoices', 'Invoice Submission', IC.list],
      ['/vendor/payments', 'Payments', IC.card],
    ],
  },
  {
    label: 'Account',
    items: [
      ['/vendor/notifications', 'Notifications', IC.bell || IC.inbox],
      ['/vendor/profile', 'Vendor Profile', IC.user],
      ['/vendor/settings', 'Settings', IC.settings],
    ],
  },
];

export default function VendorLayout() {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  useVendorBootstrap();

  const crumbs = crumbsFor(NAV, loc.pathname, 'Vendor');
  const unread = Number(state.unreadNotifications || 0);

  async function logout() {
    await actions.logout();
    navigate('/vendor/login', { replace: true });
  }

  return (
    <div className="co-app co-vendor">
      <aside className={`co-side${open ? ' open' : ''}`} aria-label="Vendor navigation">
        <div className="brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0E7490,#0D9488)' }}>{IC.building}</span>
          <div>
            <b>CompanyOS Vendor</b>
            <small>Partner portal</small>
          </div>
        </div>
        <span className="co-app-badge">Vendor application</span>
        <nav className="co-nav">
          {NAV.map((s) => (
            <React.Fragment key={s.label}>
              <div className="co-nav-label">{s.label}</div>
              {s.items.map(([path, label, icon]) => (
                <NavLink key={path} to={path} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
                  {icon}
                  {label}
                  {path === '/vendor/notifications' && unread > 0 && <span className="count">{unread}</span>}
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
            <small>{state.user?.role || 'vendor'}</small>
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
          <button className="co-burger" aria-label="Open vendor menu" onClick={() => setOpen(true)}>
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
            <NotificationBell centerPath="/vendor/notifications" />
            <ProfileMenu appBase="/vendor" appLabel="Vendor" />
          </div>
        </header>
        <main className="co-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
