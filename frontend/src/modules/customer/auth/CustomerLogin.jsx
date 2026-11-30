import React, { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import { appConfig, homeFor, personaFor, ROLE_APPS } from '../../../modules/roles.js';

/**
 * CUSTOMER application login — the service portal entry point. Client-side
 * users (CLIENT_ADMIN / CLIENT_USER) land in the portal; firm staff are
 * redirected to their own application with a clear explanation.
 */
export default function CustomerLogin() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const conf = appConfig('user');

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'CUSTOMER') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !pass) return setErr('Enter your business email and password.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.login(email.trim(), pass);
      if (personaFor(r.user)?.key !== 'CUSTOMER') {
        setErr(
          `This is the Customer service portal. Your account (${r.user?.role}) belongs to the ${personaFor(r.user)?.label || 'internal staff'} application — taking you there.`,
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
    <div className="co-gate co-customer" style={{ '--co-accent': '#0D9488' }}>
      <div className="co-gate-links">
        {Object.values(ROLE_APPS).filter((a) => a.key !== 'user').map((a) => (
          <Link key={a.key} to={a.login}>{a.label.replace('CompanyOS ', '')}</Link>
        ))}
      </div>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0D9488,#2563EB)' }}>{IC.briefcase}</span>
          <div>
            <b>CompanyOS Customer</b>
            <small>Modern service portal</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Sign in to your service portal</h2>
          <p className="sub">Track engagements, purchase services, pay securely and message the firm's AI-assisted departments.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field">
            <label>Business email</label>
            <input type="email" autoComplete="email" placeholder="you@yourcompany.in" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="co-gate-forgot"><Link to="/user/forgot-password">Forgot password?</Link></div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Signing in…' : 'Enter customer portal'}
          </button>
          <ul className="co-gate-feats">
            <li>{IC.check} Browse &amp; purchase services with Razorpay checkout</li>
            <li>{IC.check} Track every request through the AI workflow</li>
            <li>{IC.check} Invoices, documents and verified payment history</li>
          </ul>
          <div className="co-gate-alt">
            <span>No account yet?</span>
            <Link className="btn sm" to="/user/register">Register your business</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
