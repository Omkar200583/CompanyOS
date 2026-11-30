import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import IC from '../../components.jsx';
import { authService } from '../../services/auth.service.js';
import { ROLE_APPS } from '../../modules/roles.js';

const ACCENTS = { admin: '#4F46E5', user: '#0D9488', manager: '#7C3AED', employee: '#D97706', vendor: '#0E7490' };
const MIN_LENGTH = 8;

/** Branding + the "back to sign in" target for a portal (or the generic root). */
function portal(app) {
  const conf = app ? ROLE_APPS[app] : null;
  return {
    accent: (app && ACCENTS[app]) || '#2563EB',
    name: conf ? conf.label : 'CompanyOS',
    login: conf ? conf.login : '/',
    prefix: conf ? conf.base : '',
  };
}

function Shell({ app, title, sub, children }) {
  const p = portal(app);
  return (
    <div className={`co-gate${app ? ` co-${app}` : ''}`} style={{ '--co-accent': p.accent }}>
      <div>
        <div className="co-gate-brand">
          <span className="logo" style={{ background: p.accent }}>{IC.shield}</span>
          <div>
            <b>{p.name}</b>
            <small>Account recovery</small>
          </div>
        </div>
        <div className="co-gate-card">
          <h2>{title}</h2>
          {sub && <p className="sub">{sub}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}

function PasswordField({ label, value, onChange, autoComplete, id }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="co-pw">
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="co-pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

/** Step 1: ask for the account email. The answer is the same whether or not the account exists. */
export function ForgotPasswordPage({ app = null }) {
  const p = portal(app);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr('Enter the email address you sign in with.');
    setBusy(true);
    setErr('');
    try {
      await authService.forgotPassword(email.trim());
      setSent(true);
    } catch (e2) {
      setErr(e2.code === 'NETWORK' ? e2.message : e2.message || 'Could not send the reset link. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <Shell app={app} title="Check your email">
        <div className="banner info">{IC.info} <div>If an account exists for <b>{email.trim()}</b>, a reset link is on its way. It works once and expires in 30 minutes.</div></div>
        <p className="muted" style={{ fontSize: 12.5 }}>Nothing arrived? Check spam, or ask your firm’s administrator to confirm the address on your account.</p>
        <div className="co-gate-alt"><Link to={p.login}>Back to sign in</Link></div>
      </Shell>
    );
  }

  return (
    <Shell app={app} title="Reset your password" sub="Enter your account email and we’ll send a link to choose a new password.">
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }} noValidate>
        {err && <div className="err-box show" role="alert">{IC.alert} {err}</div>}
        <div className="field">
          <label htmlFor="fp-email">Email</label>
          <input id="fp-email" type="email" autoComplete="email" placeholder="you@yourcompany.in" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
          {busy ? 'Sending…' : 'Send reset link'}
        </button>
      </form>
      <div className="co-gate-alt"><Link to={p.login}>Back to sign in</Link></div>
    </Shell>
  );
}

/** Step 2: the emailed link opens here with ?token=…; choose a new password. */
export function ResetPasswordPage({ app = null }) {
  const p = portal(app);
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <Shell app={app} title="This reset link is incomplete" sub="The link is missing its reset code. Open the link from the email again, or request a new one.">
        <Link className="btn primary" to={`${p.prefix}/forgot-password`} style={{ justifyContent: 'center' }}>Request a new link</Link>
        <div className="co-gate-alt"><Link to={p.login}>Back to sign in</Link></div>
      </Shell>
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (pw.length < MIN_LENGTH) return setErr(`Use at least ${MIN_LENGTH} characters.`);
    if (pw !== pw2) return setErr('The two passwords don’t match.');
    setBusy(true);
    setErr('');
    try {
      await authService.resetPassword(token, pw);
      authService.logout(); // drop any stale session token on this device
      setDone(true);
    } catch (e2) {
      setErr(e2.code === 'NETWORK' ? e2.message : e2.message || 'Could not reset the password. Request a new link.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Shell app={app} title="Password updated" sub="Every device that was signed in has been signed out. Use your new password to sign in.">
        <Link className="btn primary" to={p.login} style={{ justifyContent: 'center' }}>Sign in</Link>
      </Shell>
    );
  }

  return (
    <Shell app={app} title="Choose a new password" sub={`At least ${MIN_LENGTH} characters.`}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }} noValidate>
        {err && (
          <div className="err-box show" role="alert">
            {IC.alert} {err}{' '}
            {/expired|invalid/i.test(err) && <Link to={`${p.prefix}/forgot-password`}>Request a new link</Link>}
          </div>
        )}
        <PasswordField id="rp-new" label="New password" value={pw} onChange={setPw} autoComplete="new-password" />
        <PasswordField id="rp-confirm" label="Confirm new password" value={pw2} onChange={setPw2} autoComplete="new-password" />
        <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
          {busy ? 'Saving…' : 'Save new password'}
        </button>
      </form>
      <div className="co-gate-alt"><Link to={p.login}>Back to sign in</Link></div>
    </Shell>
  );
}
