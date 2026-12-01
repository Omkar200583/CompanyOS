import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import SessionNotice from './SessionNotice.jsx';
import IC from '../../components.jsx';
import PortalLinks from './PortalLinks.jsx';
import { appConfig, homeFor, personaFor } from '../../modules/roles.js';
import { roleServices } from '../../services/roles.service.js';

/**
 * Sign-up for firm staff portals (Manager, Employee). Staff join an existing
 * firm, so the form asks which firm and sends an access request
 * (POST /auth/request-access). The browser only states the role it WANTS;
 * the backend/admin decides the real role. If the backend returns a session
 * for the right role we sign in and open the dashboard; otherwise we show
 * "request sent" and the user signs in once an admin approves. A backend
 * error is shown as-is, never turned into a fake success.
 */
export default function StaffRegister({ app, title, icon, accent, gradient, brandSub, intro, personaKey, emailPlaceholder, roleOptions }) {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const conf = appConfig(app);
  const [f, setF] = useState({ name: '', email: '', pass: '', firm: '', role: roleOptions?.[0]?.value || '', phone: '' });
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === personaKey) {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (f.name.trim().length < 2) return setErr('Enter your full name.');
    if (!f.email.trim()) return setErr('Enter your firm email.');
    if (f.pass.length < 8) return setErr('Password must be at least 8 characters.');
    setBusy(true);
    setErr('');
    setOk('');
    try {
      const r = await roleServices.requestStaffAccess({
        name: f.name.trim(),
        email: f.email.trim(),
        password: f.pass,
        firm: f.firm.trim() || undefined,
        requestedRole: f.role || app,
        phone: f.phone.trim() || undefined,
      });
      if (r?.token && r?.user) {
        const lr = await actions.login(f.email.trim(), f.pass);
        if (personaFor(lr.user)?.key === personaKey) {
          actions.toast('Account created — opening your dashboard');
          navigate(conf.home, { replace: true });
        } else {
          navigate(homeFor(lr.user), { replace: true });
        }
      } else {
        setOk(r?.message || `Request sent. Once a firm admin approves it, sign in at ${conf.login}.`);
      }
    } catch (e2) {
      // Not a failure: the earlier request is saved and waiting for the admin.
      if (e2.code === 'REQUEST_ALREADY_PENDING') {
        setOk(`${e2.message} You do not need to sign up again.`);
        return;
      }
      const routeMissing = /^Route .* not found$/.test(e2.message || '');
      setErr(
        routeMissing
          ? 'The backend you are running is an older version without POST /auth/request-access. Restart it from the updated project (backend/), or ask your admin to create your account.'
          : e2.code === 'NO_FIRM_CONFIGURED'
            ? e2.message
            : e2.code === 'FIRM_REQUIRED'
              ? e2.message
              : e2.code === 'FIRM_NOT_FOUND'
                ? e2.message
                : e2.message || 'Sign up failed',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`co-gate co-${app}`} style={{ '--co-accent': accent }}>
      <PortalLinks current={app} mode="register" />
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: gradient }}>{icon}</span>
          <div>
            <b>CompanyOS {conf.label.replace('CompanyOS ', '')}</b>
            <small>{brandSub}</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>{title}</h2>
          <p className="sub">{intro}</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          {ok && (
            <div className="banner info" role="status">
              {IC.info}
              <div>
                {ok} Your firm admin approves it under <b>Admin → Access Requests</b>.{' '}
                <Link to={conf.login}>Go to sign in</Link>
              </div>
            </div>
          )}
          <div className="field"><label>Full name</label>
            <input autoComplete="name" value={f.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="field"><label>Firm email</label>
            <input type="email" autoComplete="email" placeholder={emailPlaceholder} value={f.email} onChange={(e) => set('email', e.target.value)} />
          </div>
          <div className="field"><label>Password (min 8 characters)</label>
            <input type="password" autoComplete="new-password" value={f.pass} onChange={(e) => set('pass', e.target.value)} />
          </div>
          <div className="field"><label>Firm name or code (optional — leave empty for the default firm)</label>
            <input value={f.firm} onChange={(e) => set('firm', e.target.value)} />
          </div>
          {roleOptions?.length > 1 && (
            <div className="field"><label>Your role</label>
              <select value={f.role} onChange={(e) => set('role', e.target.value)}>
                {roleOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
          <div className="field"><label>Phone (optional)</label>
            <input value={f.phone} onChange={(e) => set('phone', e.target.value)} />
          </div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Submitting…' : 'Create account'}
          </button>
          <div className="co-gate-alt">
            <span>Already have an account?</span>
            <Link to={conf.login}>Sign in</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
