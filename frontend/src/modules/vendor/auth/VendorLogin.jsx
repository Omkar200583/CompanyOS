import React, { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import { appConfig, homeFor, personaFor, ROLE_APPS } from '../../../modules/roles.js';

/**
 * VENDOR application login — the professional partner portal. Only backend
 * `vendor` accounts enter; other roles are routed to their own applications.
 */
export default function VendorLogin() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const conf = appConfig('vendor');

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'VENDOR') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (!email.trim() || !pass) return setErr('Enter your vendor account email and password.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.login(email.trim(), pass);
      if (personaFor(r.user)?.key !== 'VENDOR') {
        setErr(
          `This is the Vendor partner portal. Your account (${r.user?.role}) signs in at the ${personaFor(r.user)?.label || 'internal'} application — taking you there.`,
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
    <div className="co-gate co-vendor" style={{ '--co-accent': '#0E7490' }}>
      <div className="co-gate-links">
        {Object.values(ROLE_APPS).filter((a) => a.key !== 'vendor').map((a) => (
          <Link key={a.key} to={a.login}>{a.label.replace('CompanyOS ', '')}</Link>
        ))}
      </div>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0E7490,#0D9488)' }}>{IC.building}</span>
          <div>
            <b>CompanyOS Vendor</b>
            <small>Professional partner portal</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Partner sign in</h2>
          <p className="sub">Your agreements, assigned work orders, deliverables and payment records — only your own authorized data.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field">
            <label>Vendor email</label>
            <input type="email" autoComplete="email" placeholder="accounts@yourvendor.in" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="co-gate-forgot"><Link to="/vendor/forgot-password">Forgot password?</Link></div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Signing in…' : 'Enter partner portal'}
          </button>
          <ul className="co-gate-feats">
            <li>{IC.check} Agreements and assigned work orders</li>
            <li>{IC.check} Deliverable submission and document upload</li>
            <li>{IC.check} Invoice submission and payment tracking</li>
          </ul>
          <div className="co-gate-alt">
            <span>New vendor?</span>
            <Link className="btn sm" to="/vendor/register">Register interest</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
