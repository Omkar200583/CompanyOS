import React, { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import { appConfig, homeFor, personaFor, ROLE_APPS } from '../../../modules/roles.js';

/**
 * EMPLOYEE application login — the productivity & task workspace entry.
 * Only accountant/reviewer firm staff enter; clients, managers and vendors
 * are pointed to their own applications.
 */
export default function EmployeeLogin() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const conf = appConfig('employee');

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'EMPLOYEE') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !pass) return setErr('Enter your firm email and password.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.login(email.trim(), pass);
      if (personaFor(r.user)?.key !== 'EMPLOYEE') {
        setErr(
          `This is the Employee application. Your account (${r.user?.role}) signs in at the ${personaFor(r.user)?.label || 'staff'} application — taking you there.`,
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
    <div className="co-gate co-employee" style={{ '--co-accent': '#D97706' }}>
      <div className="co-gate-links">
        {Object.values(ROLE_APPS).filter((a) => a.key !== 'employee').map((a) => (
          <Link key={a.key} to={a.login}>{a.label.replace('CompanyOS ', '')}</Link>
        ))}
      </div>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#D97706,#DC2626)' }}>{IC.checkSquare}</span>
          <div>
            <b>CompanyOS Employee</b>
            <small>Productivity &amp; task workspace</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Employee sign in</h2>
          <p className="sub">Your assigned work, sign-off queue, deadlines and department operations in one workspace.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field">
            <label>Firm email</label>
            <input type="email" autoComplete="email" placeholder="you@yourfirm.in" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="co-gate-forgot"><Link to="/employee/forgot-password">Forgot password?</Link></div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Signing in…' : 'Enter employee workspace'}
          </button>
          <ul className="co-gate-feats">
            <li>{IC.check} Assigned tasks and expert sign-off queue</li>
            <li>{IC.check} Deadlines, document verification and submissions</li>
            <li>{IC.check} Department workspace and performance statistics</li>
          </ul>
          <div className="co-gate-alt">
            <span>New employee?</span>
            <Link className="btn sm" to="/employee/register">Sign up</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
