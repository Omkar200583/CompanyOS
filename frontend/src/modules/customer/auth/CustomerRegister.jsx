import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import PortalLinks from '../../../shared/components/PortalLinks.jsx';
import { appConfig, homeFor, personaFor } from '../../../modules/roles.js';
import { roleServices } from '../../../services/roles.service.js';

/**
 * CUSTOMER sign-up. Creates your business as a client of the firm plus your
 * CLIENT_ADMIN login (POST /clients/register), signs you in and opens the
 * Customer dashboard. (A firm administrator registers from /admin/register.)
 */
export default function CustomerRegister() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const conf = appConfig('user');
  const [f, setF] = useState({ name: '', email: '', pass: '', biz: '', gstin: '', firm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  if (state.user && !state.needsCompany && personaFor(state.user)?.key === 'CUSTOMER') {
    return <Navigate to={conf.home} replace />;
  }

  async function submit(e) {
    e.preventDefault();
    if (f.name.trim().length < 2) return setErr('Enter your full name.');
    if (!f.email.trim()) return setErr('Enter your business email.');
    if (f.biz.trim().length < 2) return setErr('Enter your business name.');
    if (f.pass.length < 8) return setErr('Password must be at least 8 characters.');
    setBusy(true);
    setErr('');
    try {
      await roleServices.registerClient({
        name: f.name.trim(),
        email: f.email.trim(),
        password: f.pass,
        businessName: f.biz.trim(),
        gstin: f.gstin.trim() || undefined,
        firm: f.firm.trim() || undefined,
      });
      const r = await actions.login(f.email.trim(), f.pass);
      actions.toast('Account created — opening your dashboard');
      navigate(homeFor(r.user) || conf.home, { replace: true });
    } catch (e2) {
      setErr(e2.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="co-gate co-customer" style={{ '--co-accent': '#0D9488' }}>
      <PortalLinks current="user" mode="register" />
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0D9488,#2563EB)' }}>{IC.briefcase}</span>
          <div>
            <b>CompanyOS Customer</b>
            <small>Create your business account</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Customer sign up</h2>
          <p className="sub">Create your business account to buy services, track requests and download deliverables.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          <div className="field"><label>Your full name</label>
            <input autoComplete="name" value={f.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="field"><label>Business email</label>
            <input type="email" autoComplete="email" placeholder="you@yourcompany.in" value={f.email} onChange={(e) => set('email', e.target.value)} />
          </div>
          <div className="field"><label>Business name</label>
            <input autoComplete="organization" value={f.biz} onChange={(e) => set('biz', e.target.value)} />
          </div>
          <div className="field"><label>GSTIN (optional)</label>
            <input maxLength={15} value={f.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} />
          </div>
          <div className="field"><label>Firm name (required when this platform hosts several firms)</label>
            <input placeholder="e.g. Acme Advisory" value={f.firm} onChange={(e) => set('firm', e.target.value)} />
          </div>
          <div className="field"><label>Password (min 8 characters)</label>
            <input type="password" autoComplete="new-password" value={f.pass} onChange={(e) => set('pass', e.target.value)} />
          </div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Creating…' : 'Create account & open dashboard'}
          </button>
          <div className="co-gate-alt">
            <span>Already registered?</span>
            <Link to="/user/login">Sign in</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
