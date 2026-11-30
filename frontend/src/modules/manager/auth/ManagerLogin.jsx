import React, { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import { appConfig, homeFor, personaFor, ROLE_APPS } from '../../../modules/roles.js';

/**
 * MANAGER application login — the operations & team control center.
 * Only backend `manager` accounts enter; admins use the Admin application.
 */
export default function ManagerLogin() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const conf = appConfig('manager');

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'MANAGER') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !pass) return setErr('Enter your manager credentials.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.login(email.trim(), pass);
      if (personaFor(r.user)?.key !== 'MANAGER') {
        setErr(
          `This is the Manager application. Your account (${r.user?.role}) belongs to the ${personaFor(r.user)?.label || 'staff'} application — taking you there.`,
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
    <div className="co-gate co-manager" style={{ '--co-accent': '#7C3AED' }}>
      <div className="co-gate-links">
        {Object.values(ROLE_APPS).filter((a) => a.key !== 'manager').map((a) => (
          <Link key={a.key} to={a.login}>{a.label.replace('CompanyOS ', '')}</Link>
        ))}
      </div>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#7C3AED,#2563EB)' }}>{IC.activity}</span>
          <div>
            <b>CompanyOS Manager</b>
            <small>Operations &amp; team control center</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Manager sign in</h2>
          <p className="sub">Team workload, SLA compliance, escalations, approvals and department operations.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field">
            <label>Manager email</label>
            <input type="email" autoComplete="email" placeholder="manager@yourfirm.in" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="co-gate-forgot"><Link to="/manager/forgot-password">Forgot password?</Link></div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Signing in…' : 'Enter manager control center'}
          </button>
          <ul className="co-gate-feats">
            <li>{IC.check} Team management and employee workload</li>
            <li>{IC.check} SLA compliance, escalations &amp; deliverable reviews</li>
            <li>{IC.check} Approval decisions and department operations</li>
          </ul>
          <div className="co-gate-alt">
            <span>New manager?</span>
            <Link className="btn sm" to="/manager/register">Sign up</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
