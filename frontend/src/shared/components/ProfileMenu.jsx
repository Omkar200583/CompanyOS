import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import IC from '../../components.jsx';
import { homeFor } from '../../modules/roles.js';

/**
 * Header profile menu shared by the five application layouts: identity,
 * theme toggle, link to the user's own application home and logout.
 */
export default function ProfileMenu({ appBase, appLabel }) {
  const { state, actions } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();
  const user = state.user;

  useEffect(() => {
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const initials = ((user && user.name) || '?')
    .split(' ')
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  async function logout() {
    setOpen(false);
    await actions.logout();
    navigate(appBase ? `${appBase}/login` : '/', { replace: true });
  }

  return (
    <div className="co-profile" ref={ref}>
      <button className="co-profile-btn" aria-label="Account menu" onClick={() => setOpen((o) => !o)}>
        <span className="avatar">{initials}</span>
        <span className="co-profile-name">
          <b>{(user && user.name) || '—'}</b>
          <small>{(user && user.role) || ''}</small>
        </span>
      </button>
      {open && (
        <div className="co-menu" role="dialog" aria-label="Account">
          <div className="co-menu-head">
            <b>{(user && user.name) || '—'}</b>
            <small className="cellsub">{(user && user.email) || ''} · {appLabel}</small>
          </div>
          <div className="co-menu-body">
            {appBase && (
              <Link className="co-menu-item" to={`${appBase}/profile`} onClick={() => setOpen(false)}>
                {IC.user} My profile
              </Link>
            )}
            {appBase && (
              <Link className="co-menu-item" to={`${appBase}/settings`} onClick={() => setOpen(false)}>
                {IC.settings} Settings
              </Link>
            )}
            <button
              className="co-menu-item"
              onClick={() => actions.setTheme(state.ui.theme === 'dark' ? 'light' : 'dark')}
            >
              {state.ui.theme === 'dark' ? IC.sun : IC.moon}
              {state.ui.theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </button>
            <button className="co-menu-item" onClick={() => navigate(homeFor(user))}>
              {IC.zap} My workspace home
            </button>
            <button className="co-menu-item danger" onClick={logout}>
              {IC.logout || IC.settings} Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
