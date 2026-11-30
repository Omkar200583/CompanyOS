import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { testHealth } from '../api.js';
import IC from '../components.jsx';
import { homeFor, ROLE_APPS } from '../modules/roles.js';

const PORTAL_ORDER = ['admin', 'user', 'manager', 'employee', 'vendor'];
const PORTALS = {
  admin: { icon: 'shield', accent: '#4F46E5', name: 'Admin', blurb: 'Platform, users, finance, AI agents & audit' },
  user: { icon: 'briefcase', accent: '#0D9488', name: 'Customer', blurb: 'Services, requests, payments & documents' },
  manager: { icon: 'users', accent: '#7C3AED', name: 'Manager', blurb: 'Team, approvals, SLA & escalations' },
  employee: { icon: 'checkSquare', accent: '#D97706', name: 'Employee', blurb: 'Assigned tasks, verification & submissions' },
  vendor: { icon: 'file', accent: '#0E7490', name: 'Vendor', blurb: 'Agreements, work orders & invoices' },
};

/* Auth gate: landing → login / register → company setup. All calls hit the real backend. */
export default function Landing() {
  const { state, actions } = useStore();
  const [screen, setScreen] = useState(state.needsCompany ? 'company' : 'landing');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: '', email: '', pass: '', coN: '', coG: '', coT: '50000', coB: '' });
  const navigate = useNavigate();
  const [apiDown, setApiDown] = useState(false);
  useEffect(() => {
    let alive = true;
    testHealth().then(() => alive && setApiDown(false)).catch(() => alive && setApiDown(true));
    return () => { alive = false; };
  }, []);
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const gateErr = m => setErr(m);
  // Role-aware: land each persona on its own workspace after authentication.
  const afterEnter = () => navigate(homeFor(state.user) || '/app/overview');

  async function doLogin() {
    if (!f.email.trim() || !f.pass) return gateErr('Enter email and password.');
    setBusy(true); setErr('');
    try {
      const r = await actions.login(f.email.trim(), f.pass);
      navigate(homeFor(r.user) || '/app/overview');
    }
    catch (e) { gateErr(e.code === 'NETWORK' ? e.message : (e.message || 'Login failed')); }
    setBusy(false);
  }
  async function doRegister() {
    if (!f.name.trim() || f.name.trim().length < 2) return gateErr('Enter your full name.');
    if (f.pass.length < 8) return gateErr('Password must be at least 8 characters.');
    setBusy(true); setErr('');
    try { await actions.register(f.name.trim(), f.email.trim(), f.pass); setScreen('company'); }
    catch (e) { gateErr(e.message || 'Registration failed'); }
    setBusy(false);
  }
  async function doCreateCompany() {
    const name = f.coN.trim();
    if (!name || name.length < 2) return gateErr('Enter the company name.');
    setBusy(true); setErr('');
    try {
      await actions.createCompany({
        name, gstin: f.coG.trim() || undefined,
        settings: { approvalThresholdRupees: Number(f.coT || 50000), monthlyBudgetRupees: f.coB.trim() ? Number(f.coB) : null },
      });
      afterEnter();
    } catch (e) { gateErr(e.message || 'Company creation failed'); }
    setBusy(false);
  }

  const errBox = err && <div className="err-box show">{IC.alert} {err}</div>;
  const busyBtn = (label, fn) => <button className="btn primary" disabled={busy} onClick={fn} style={{ width: '100%', justifyContent: 'center' }}>{busy ? '…' : label}</button>;

  return (
    <div className="gate">
      <div className="gate-hero">
        <div className="brand" style={{ padding: 0, position: 'relative', zIndex: 1 }}>
          <span className="logo" aria-hidden="true">{IC.zap}</span>
          <div><b>CompanyOS</b><small>AI Finance Command Center</small></div>
        </div>
        <div>
          <h1>Finance, tax &amp; compliance work, <span className="grad">run by AI agents and approved by experts.</span></h1>
          <p>One platform for your firm, your customers, your team and your vendors. Every request is prepared by AI, reviewed by a qualified person and tracked from submission to payment.</p>
          <div className="gate-features">
            <div className="gf"><b>{IC.users} Five role-based portals</b>Admin, customer, manager, employee and vendor each get their own workspace.</div>
            <div className="gf"><b>{IC.bot} AI agents + human approval</b>Agents prepare the work; people review and approve it.</div>
            <div className="gf"><b>{IC.card} Billing &amp; payments</b>Invoices, ledger and online checkout in one place.</div>
            <div className="gf"><b>{IC.shield} Audit &amp; access control</b>Server-side permissions and an audit trail on sensitive actions.</div>
          </div>
        </div>
        <div className="hero-mono" style={{ position: 'relative', zIndex: 1 }}>Secure sign-in · role-based access · every action logged</div>
      </div>
      <div className="gate-side">
        <div className="auth-card">
          <div className="gate-mobile-brand brand" style={{ padding: '0 0 14px' }}>
            <span className="logo" aria-hidden="true">{IC.zap}</span>
            <div><b style={{ color: 'var(--text)' }}>CompanyOS</b><small>AI Finance Command Center</small></div>
          </div>
          {screen === 'landing' && <>
            <h2>Choose your portal</h2>
            <div className="sub">Pick the workspace you belong to, or sign in once and we will take you to the right one.</div>
            {errBox}
            <nav className="portal-list" aria-label="Choose your portal">
              {PORTAL_ORDER.map((k) => {
                const m = PORTALS[k];
                return (
                  <Link key={k} className="portal" to={ROLE_APPS[k].login} style={{ '--pa': m.accent }}>
                    <span className="pi" aria-hidden="true">{IC[m.icon]}</span>
                    <span className="pt"><b>{m.name} portal</b><small>{m.blurb}</small></span>
                    <span className="pg" aria-hidden="true">&rarr;</span>
                  </Link>
                );
              })}
            </nav>
            <div className="flex" style={{ flexDirection: 'column', gap: 9, alignItems: 'stretch', marginTop: 14 }}>
              <button className="btn primary" onClick={() => setScreen('login')} style={{ justifyContent: 'center' }}>{IC.user} Sign in (any role)</button>
              <button className="btn" onClick={() => setScreen('register')} style={{ justifyContent: 'center' }}>Register a new firm</button>
            </div>
            <div className="alt">
              Sign up:{' '}
              {PORTAL_ORDER.filter((k) => ROLE_APPS[k].register).map((k, i) => (
                <React.Fragment key={k}>{i > 0 && ' · '}<Link to={ROLE_APPS[k].register}>{PORTALS[k].name}</Link></React.Fragment>
              ))}
            </div>
            {apiDown && <div className="gate-note" role="status">The CompanyOS API is not reachable. Start the backend (<span className="mono">npm run dev</span> in <span className="mono">backend/</span>) with MongoDB, then reload.</div>}
          </>}
          {screen === 'login' && <>
            <h2>Welcome back</h2><div className="sub">Sign in to your CompanyOS workspace.</div>
            {errBox}
            <div className="field"><label>Email</label><input type="email" placeholder="you@company.com" autoComplete="email" value={f.email} onChange={e => set('email', e.target.value)} /></div>
            <div className="field"><label>Password</label><input type="password" placeholder="••••••••" autoComplete="current-password" value={f.pass} onChange={e => set('pass', e.target.value)} onKeyDown={e => e.key === 'Enter' && doLogin()} /></div>
            <div className="gate-forgot"><Link to="/forgot-password">Forgot password?</Link></div>
            {busyBtn('Sign in', doLogin)}
            <div className="alt">No account? <a href="#register" onClick={e => { e.preventDefault(); setScreen('register'); setErr(''); }}>Create one</a></div>
          </>}
          {screen === 'register' && <>
            <h2>Create your account</h2><div className="sub">You will bootstrap the company as its administrator.</div>
            {errBox}
            <div className="field"><label>Full name</label><input placeholder="Your name" value={f.name} onChange={e => set('name', e.target.value)} /></div>
            <div className="field"><label>Email</label><input type="email" placeholder="you@company.com" autoComplete="email" value={f.email} onChange={e => set('email', e.target.value)} /></div>
            <div className="field"><label>Password (min 8 chars)</label><input type="password" placeholder="••••••••" autoComplete="new-password" value={f.pass} onChange={e => set('pass', e.target.value)} /></div>
            {busyBtn('Create account', doRegister)}
            <div className="alt">Already registered? <a href="#login" onClick={e => { e.preventDefault(); setScreen('login'); setErr(''); }}>Sign in</a></div>
          </>}
          {screen === 'company' && <>
            <h2>Set up your company</h2><div className="sub">This creates the tenant that all records belong to (POST /companies).</div>
            {errBox}
            <div className="field"><label>Company name</label><input placeholder="Acme Manufacturing Pvt Ltd" value={f.coN} onChange={e => set('coN', e.target.value)} /></div>
            <div className="field"><label>GSTIN (optional)</label><input placeholder="27AAACZ1234E1ZQ" value={f.coG} onChange={e => set('coG', e.target.value)} /></div>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field"><label>Approval threshold (₹)</label><input type="number" value={f.coT} onChange={e => set('coT', e.target.value)} /></div>
              <div className="field"><label>Monthly budget (₹)</label><input type="number" placeholder="200000" value={f.coB} onChange={e => set('coB', e.target.value)} /></div>
            </div>
            {busyBtn('Create company & enter', doCreateCompany)}
          </>}
        </div>
      </div>
    </div>
  );
}
