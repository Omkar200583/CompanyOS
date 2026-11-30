import React, { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import { appConfig, homeFor, personaFor, ROLE_APPS } from '../../../modules/roles.js';

/**
 * ADMIN application login — independent authentication screen for the
 * enterprise command center. Uses the existing JWT login action; a user
 * whose role is not admin is sent to their own application, never into
 * this one. Admin accounts are provisioned internally; there is no public
 * admin registration.
 */
export default function AdminLogin() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const conf = appConfig('admin');

  // Already signed in? Route by role — admins straight in, others to their app.
  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'ADMIN') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !pass) return setErr('Enter your admin credentials.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.login(email.trim(), pass);
      // Persona check (case-safe): only the admin persona may enter this app.
      if (personaFor(r.user)?.key !== 'ADMIN') {
        setErr(
          `This is the ${conf.label} application. Your account (${r.user?.role}) does not have admin access — continuing to your own workspace.`,
        );
        setTimeout(() => navigate(homeFor(r.user), { replace: true }), 1400);
        return;
      }
      navigate(conf.home, { replace: true });
    } catch (e2) {
      setErr(e2.code === 'EMAIL_NOT_VERIFIED' ? 'Your email address is not verified yet. Open the verification link we emailed you, or open Verify email to request a new link.' : e2.code === 'NETWORK' ? e2.message : e2.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="co-gate co-admin" style={{ '--co-accent': '#4F46E5' }}>
      <div className="co-gate-links">
        {Object.values(ROLE_APPS).filter((a) => a.key !== 'admin').map((a) => (
          <Link key={a.key} to={a.login}>{a.label.replace('CompanyOS ', '')}</Link>
        ))}
      </div>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)' }}>{IC.shield}</span>
          <div>
            <b>CompanyOS Admin</b>
            <small>Enterprise command center</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Administrator sign in</h2>
          <p className="sub">Full-platform control: users, departments, AI agents, finance, compliance and audit.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field">
            <label>Admin email</label>
            <input type="email" autoComplete="email" placeholder="admin@yourfirm.in" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="co-gate-forgot"><Link to="/admin/forgot-password">Forgot password?</Link></div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Signing in…' : 'Enter Admin application'}
          </button>
          <ul className="co-gate-feats">
            <li>{IC.check} Manage users, customers, employees, managers &amp; vendors</li>
            <li>{IC.check} Monitor AI agents, workflows, approvals &amp; compliance</li>
            <li>{IC.check} Financial overview, payments, reports &amp; audit logs</li>
          </ul>
          <div className="co-gate-alt">
            <span>New firm?</span>
            <Link className="btn sm" to="/admin/register">Create admin account</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
