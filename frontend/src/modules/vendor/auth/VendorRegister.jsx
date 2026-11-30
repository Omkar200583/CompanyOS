import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../../../store.jsx';
import SessionNotice from '../../../shared/components/SessionNotice.jsx';
import IC from '../../../components.jsx';
import PortalLinks from '../../../shared/components/PortalLinks.jsx';
import { appConfig, personaFor } from '../../../modules/roles.js';
import { vendorApi } from '../services/vendor.api.js';

/**
 * VENDOR application registration. POST /vendor/register is the documented
 * backend contract for vendor onboarding — until the backend deploys it the
 * screen shows the backend's real error instead of a fake success.
 */
export default function VendorRegister() {
  const { actions } = useStore();
  const navigate = useNavigate();
  const conf = appConfig('vendor');
  const [f, setF] = useState({ org: '', email: '', password: '', gstin: '', services: '', contact: '', firm: '' });
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  async function submit(e) {
    e.preventDefault();
    if (!f.org.trim() || !f.email.trim() || f.password.length < 8) return setErr('Organization name, contact email, and password (min 8 chars) are required.');
    setBusy(true);
    setErr('');
    try {
      const r = await vendorApi.register({
        name: f.org.trim(),
        email: f.email.trim(),
        password: f.password,
        gstin: f.gstin.trim() || undefined,
        services: f.services.split(',').map((s) => s.trim()).filter(Boolean),
        contactPhone: f.contact.trim() || undefined,
        firm: f.firm.trim() || undefined,
      });
      if (r?.token && r?.user) {
        await actions.login(f.email.trim(), f.password);
        actions.toast('Vendor account created — signing you in');
        navigate(conf.home, { replace: true });
      } else {
        setOk(
          r?.message ||
            'Registration request recorded by the backend. Once the vendor team provisions your login, sign in at /vendor/login.',
        );
      }
    } catch (e2) {
      setErr(
        e2.code === 'NO_FIRM_CONFIGURED' || e2.code === 'FIRM_REQUIRED' || e2.code === 'FIRM_NOT_FOUND'
          ? e2.message
          : e2.message || 'Registration failed',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="co-gate co-vendor" style={{ '--co-accent': '#0E7490' }}>
      <PortalLinks current="vendor" mode="register" />
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: 'linear-gradient(135deg,#0E7490,#0D9488)' }}>{IC.building}</span>
          <div>
            <b>CompanyOS Vendor</b>
            <small>Partner onboarding</small>
          </div>
        </div>
        <form className="co-gate-card" onSubmit={submit}>
          <SessionNotice />
          <h2>Register as a vendor partner</h2>
          <p className="sub">Tell the firm who you are and what you supply; onboarding is completed by the vendor management team.</p>
          {err && <div className="err-box show">{IC.alert} {err}</div>}
          {ok && <div className="banner info">{IC.info} <div>{ok}</div></div>}
          <div className="field"><label>Organization name</label>
            <input value={f.org} onChange={(e) => set('org', e.target.value)} />
          </div>
          <div className="field"><label>Firm name (required when this platform hosts several firms)</label>
            <input placeholder="e.g. Acme Advisory" value={f.firm} onChange={(e) => set('firm', e.target.value)} />
          </div>
          <div className="field"><label>Contact email</label>
            <input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
          </div>
          <div className="field"><label>Password (min 8 characters)</label>
            <input type="password" value={f.password} onChange={(e) => set('password', e.target.value)} />
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="field"><label>GSTIN (optional)</label>
              <input maxLength={15} value={f.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} />
            </div>
            <div className="field"><label>Phone (optional)</label>
              <input value={f.contact} onChange={(e) => set('contact', e.target.value)} />
            </div>
          </div>
          <div className="field"><label>Services offered (comma-separated)</label>
            <input placeholder="Courier, Printing, IT support" value={f.services} onChange={(e) => set('services', e.target.value)} />
          </div>
          <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Submitting…' : 'Submit registration'}
          </button>
          <div className="co-gate-alt">
            <span>Already onboarded?</span>
            <Link to="/vendor/login">Sign in</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
