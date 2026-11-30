import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import PortalLinks from '../../../shared/components/PortalLinks.jsx';
import { appConfig, homeFor, personaFor } from '../../../modules/roles.js';

/**
 * ADMIN sign-up. An administrator exists because they registered a firm:
 * step 1 creates the account (POST /auth/register), step 2 creates the
 * company tenant (POST /companies). The backend makes the registering user
 * that company's admin, then they land on the Admin dashboard.
 */
export default function AdminRegister() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const conf = appConfig('admin');
  const [step, setStep] = useState(state.needsCompany ? 'company' : 'account');
  const [f, setF] = useState({ name: '', email: '', pass: '', coN: '', coG: '', coT: '50000' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  if (state.user && !state.needsCompany && step === 'account' && personaFor(state.user)?.key === 'ADMIN') {
    return <Navigate to={conf.home} replace />;
  }

  async function register(e) {
    e.preventDefault();
    if (f.name.trim().length < 2) return setErr('Enter your full name.');
    if (!f.email.trim()) return setErr('Enter your email.');
    if (f.pass.length < 8) return setErr('Password must be at least 8 characters.');
    setBusy(true);
    setErr('');
    try {
      const r = await actions.register(f.name.trim(), f.email.trim(), f.pass);
      // Brevo verification email: tell the user honestly whether it went out.
      if (r.emailVerificationSent === false) {
        actions.toast('Account created, but the verification email could not be sent right now. You can continue and resend it later from the sign-in screen.');
      } else {
        actions.toast('Account created — we sent a verification link to your email address.');
      }
      setStep('company');
    } catch (e2) {
      setErr(e2.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  }

  async function createCompany(e) {
    e.preventDefault();
    if (f.coN.trim().length < 2) return setErr('Enter the company name.');
    setBusy(true);
    setErr('');
    try {
      await actions.createCompany({
        name: f.coN.trim(),
        gstin: f.coG.trim() || undefined,
        settings: { approvalThresholdRupees: Number(f.coT || 50000) },
      });
      actions.toast('Firm created — opening the Admin dashboard.');
      navigate(conf.home, { replace: true });
    } catch (e2) {
      setErr(e2.message || 'Company creation failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="co-gate co-admin" style={{ '--co-accent': '#4F46E5' }}>
      <PortalLinks current="admin" mode="register" />
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#4F46E5,#7C3AED)' }}>{IC.shield}</span>
          <div>
            <b>CompanyOS Admin</b>
            <small>Create your firm</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={step === 'account' ? register : createCompany}>
          <SessionNotice />
          {step === 'account' ? (
            <>
              <h2>Administrator sign up</h2>
              <p className="sub">Create your administrator account, then set up the firm you will manage.</p>
              {err && <div className="err-box show">{IC.alert} {err}</div>}
              <div className="field"><label>Full name</label>
                <input autoComplete="name" value={f.name} onChange={(e) => set('name', e.target.value)} />
              </div>
              <div className="field"><label>Admin email</label>
                <input type="email" autoComplete="email" placeholder="admin@yourfirm.in" value={f.email} onChange={(e) => set('email', e.target.value)} />
              </div>
              <div className="field"><label>Password (min 8 characters)</label>
                <input type="password" autoComplete="new-password" value={f.pass} onChange={(e) => set('pass', e.target.value)} />
              </div>
              <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
                {busy ? 'Creating…' : 'Continue to firm setup'}
              </button>
              <p className="muted" style={{ fontSize: 11.5 }}>
                Managers and employees do not use this page: an admin adds them, or they request access from their own portal.
              </p>
            </>
          ) : (
            <>
              <h2>Set up your firm</h2>
              <p className="sub">Creates the company all records belong to. You become its administrator.</p>
              {err && <div className="err-box show">{IC.alert} {err}</div>}
              <div className="field"><label>Company name</label>
                <input placeholder="Acme Trading Pvt Ltd" value={f.coN} onChange={(e) => set('coN', e.target.value)} />
              </div>
              <div className="field"><label>GSTIN (optional)</label>
                <input maxLength={15} placeholder="27AAACZ1234E1ZQ" value={f.coG} onChange={(e) => set('coG', e.target.value.toUpperCase())} />
              </div>
              <div className="field"><label>Approval threshold (₹)</label>
                <input type="number" value={f.coT} onChange={(e) => set('coT', e.target.value)} />
              </div>
              <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
                {busy ? 'Creating…' : 'Create firm & open Admin dashboard'}
              </button>
            </>
          )}
          <div className="co-gate-alt">
            <span>Already have an admin account?</span>
            <Link to="/admin/login">Sign in</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
