import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import IC from '../../components.jsx';
import { Section } from '../components/ui.jsx';
import { authService } from '../../services/auth.service.js';
import { ROLE_APPS, homeFor } from '../../modules/roles.js';

const ACCENTS = { admin: '#4F46E5', user: '#0D9488', manager: '#7C3AED', employee: '#D97706', vendor: '#0E7490' };

/** Branding shell shared with PasswordRecovery. */
function portal(app) {
  const conf = app ? ROLE_APPS[app] : null;
  return {
    accent: (app && ACCENTS[app]) || '#2563EB',
    name: conf ? conf.label : 'CompanyOS',
    login: conf ? conf.login : '/',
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
            <small>Account email actions</small>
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

function PasswordField({ id, label, value, onChange }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="co-pw">
        <input id={id} type={show ? 'text' : 'password'} autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="co-pw-toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

/**
 * Step 1 of the email-verification lifecycle: the emailed link opens here with
 * ?token=…. Without a token (or after an invalid/expired link) the same page
 * offers the enumeration-safe resend form.
 */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [state, setState] = useState(token ? 'verifying' : 'resend');
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        await authService.verifyEmail(token);
        if (!cancelled) setState('verified');
      } catch (e) {
        if (!cancelled) {
          setState('failed');
          setErr(e.message || 'This verification link is invalid or has expired.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  async function resend(e) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr('Enter the email address you registered with.');
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const r = await authService.resendVerification(email.trim());
      setNotice(r.message || 'If your account still needs verification, a new link has been sent.');
    } catch (e2) {
      setErr(e2.code === 'VERIFICATION_COOLDOWN' ? e2.message : (e2.message || 'Could not send the email. Try again shortly.'));
    } finally {
      setBusy(false);
    }
  }

  if (state === 'verifying') {
    return (
      <Shell app="user" title="Verifying your email…" sub="One moment — we are confirming your verification link.">
        <p className="muted">Checking the link, please wait…</p>
      </Shell>
    );
  }

  if (state === 'verified') {
    return (
      <Shell app="user" title="Email verified" sub="Your email address is confirmed. Everything is ready to go.">
        <div className="banner info">{IC.info} <div>Your email address has been verified successfully.</div></div>
        <div className="co-gate-alt"><Link to="/">Continue to sign in</Link></div>
      </Shell>
    );
  }

  return (
    <Shell
      app="user"
      title={state === 'failed' ? 'Link no longer valid' : 'Verify your email'}
      sub={state === 'failed' ? err : 'Enter your account email and we will send you a fresh verification link (links expire, so a new one may be needed).'}
    >
      {state === 'failed' && <div className="err-box show" role="alert">{IC.alert} {err}</div>}
      {notice && <div className="banner info">{IC.info} <div>{notice}</div></div>}
      <form onSubmit={resend} style={{ display: 'grid', gap: 12 }} noValidate>
        <div className="field">
          <label htmlFor="ve-email">Email</label>
          <input id="ve-email" type="email" autoComplete="email" placeholder="you@yourcompany.in" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
          {busy ? 'Sending…' : 'Send verification link'}
        </button>
      </form>
      <div className="co-gate-alt"><Link to="/">Back to sign in</Link></div>
    </Shell>
  );
}

/**
 * Invitation acceptance: the emailed invite link opens here with ?token=….
 * The invited user chooses their own password; the token is single-use and
 * expiring, and the backend decides the account/role/firm — never the form.
 */
export function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <Shell app="user" title="Invitation link missing" sub="This page needs the link from your invitation email.">
        <div className="err-box show" role="alert">{IC.alert} Open the invitation email from your firm administrator and click the button inside it.</div>
        <div className="co-gate-alt"><Link to="/">Back to sign in</Link></div>
      </Shell>
    );
  }

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (pw.length < 8) return setErr('Choose a password of at least 8 characters.');
    if (pw !== pw2) return setErr('The two passwords do not match.');
    setBusy(true);
    try {
      const r = await authService.acceptInvitation(token, pw);
      setDone(true);
      setTimeout(() => {
        // Land in the portal the backend assigned — never a role chosen in the UI.
        navigate(homeFor(r.user) || '/');
      }, 1200);
    } catch (e2) {
      setErr(e2.message || 'This invitation link is invalid or has expired. Ask your firm administrator for a new invitation.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Shell app="user" title="Invitation accepted" sub="Your account is active. Taking you to your workspace…">
        <div className="banner info">{IC.info} <div>Welcome aboard! Redirecting to your workspace…</div></div>
      </Shell>
    );
  }

  return (
    <Shell app="user" title="Accept your invitation" sub="Choose the password you will use to sign in. The invitation is personal and single-use.">
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }} noValidate>
        {err && <div className="err-box show" role="alert">{IC.alert} {err}</div>}
        <PasswordField id="inv-pw" label="New password" value={pw} onChange={setPw} />
        <PasswordField id="inv-pw2" label="Confirm password" value={pw2} onChange={setPw2} />
        <button className="btn primary" disabled={busy} type="submit" style={{ width: '100%', justifyContent: 'center' }}>
          {busy ? 'Activating…' : 'Accept invitation'}
        </button>
      </form>
      <div className="co-gate-alt"><Link to="/">Back to sign in</Link></div>
    </Shell>
  );
}

/**
 * Shared "change password" card for the five portal settings/profile pages.
 * Uses POST /auth/change-password (current password required, all other
 * sessions invalidated server-side, Brevo confirmation email sent).
 */
export function ChangePasswordCard() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setNotice('');
    if (!current) return setErr('Enter your current password.');
    if (next.length < 8) return setErr('The new password must be at least 8 characters.');
    if (next !== next2) return setErr('The two new passwords do not match.');
    if (current === next) return setErr('The new password must be different from the current one.');
    setBusy(true);
    try {
      const r = await authService.changePassword(current, next);
      setNotice(r.message || 'Password updated. Other sessions have been signed out.');
      setCurrent('');
      setNext('');
      setNext2('');
    } catch (e2) {
      setErr(e2.message || 'Could not change the password. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Change password" >
      <form onSubmit={submit} style={{ display: 'grid', gap: 12, maxWidth: 420 }} noValidate>
        {err && <div className="err-box show" role="alert">{IC.alert} {err}</div>}
        {notice && <div className="banner info">{IC.info} <div>{notice}</div></div>}
        <div className="field">
          <label htmlFor="cp-current">Current password</label>
          <input id="cp-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="cp-next">New password (min 8 characters)</label>
          <input id="cp-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="cp-next2">Confirm new password</label>
          <input id="cp-next2" type="password" autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} />
        </div>
        <button className="btn primary" disabled={busy} type="submit">
          {busy ? 'Updating…' : 'Update password'}
        </button>
        <p className="muted" style={{ fontSize: 12.5 }}>Changing your password signs out your other sessions and emails you a confirmation.</p>
      </form>
    </Section>
  );
}
