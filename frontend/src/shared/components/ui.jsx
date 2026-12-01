import React from 'react';
import { Link } from 'react-router-dom';
import IC from '../../components.jsx';

/** StatCard is part of the existing design system; re-exported as a shared primitive. */
export { StatCard } from '../../components.jsx';

/**
 * Low-level UI primitives shared by the five independent applications.
 * They carry no navigation of their own — every application layout composes
 * them with its own sidebar, header and pages.
 */

/** Page scaffold: title, subtitle, action row, content grid. */
export function Page({ title, subtitle, actions, children, wide }) {
  return (
    <div className="co-page" style={wide ? { maxWidth: 'none' } : undefined}>
      <div className="co-page-head">
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="co-page-sub">{subtitle}</p>}
        </div>
        {actions && <div className="co-page-actions">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

/** Card with header/body, matching the existing design system. */
export function Section({ title, sub, right, children, className }) {
  return (
    <div className={`card${className ? ' ' + className : ''}`}>
      {(title || right) && (
        <div className="card-h">
          <h2>{title}</h2>
          {sub && <span className="sub">{sub}</span>}
          {right && <span className="right">{right}</span>}
        </div>
      )}
      <div className="card-b">{children}</div>
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="co-loading" role="status">
      <span className="skeleton" style={{ width: '38%' }} />
      <span className="skeleton" style={{ width: '62%' }} />
      <span className="skeleton" style={{ width: '50%' }} />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}

/** Empty state matching the existing `.empty` style. */
export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

/** Honest unavailability state: shows the backend's real error, never mock data. */
export function Unavailable({ error, hint }) {
  return (
    <div className="co-unavailable">
      {IC.alert}
      <div>
        <b>Not available right now</b>
        <div>{error || 'The backend did not respond to this request.'}</div>
        {hint && <div className="co-hint">{hint}</div>}
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', label }) {
  return (
    <label className="co-search">
      <span className="visually-hidden">{label || placeholder}</span>
      {IC.search || IC.list}
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

const BADGE_MAP = {
  // completed / healthy
  COMPLETED: 'b-completed', completed: 'b-completed', active: 'b-approved', ACTIVE: 'b-approved',
  approved: 'b-approved', APPROVED: 'b-approved', verified: 'b-approved', paid: 'b-approved',
  refunded: 'b-neutral', trialing: 'b-processing',
  // in-flight
  IN_PROGRESS: 'b-processing', in_progress: 'b-processing', processing: 'b-processing',
  queued: 'b-processing', running: 'b-processing', submitted: 'b-processing', open: 'b-processing',
  DRAFT: 'b-uploaded', uploaded: 'b-uploaded', draft: 'b-uploaded', created: 'b-uploaded',
  // attention
  pending: 'b-pending_approval', PENDING: 'b-pending_approval', pending_approval: 'b-pending_approval',
  PENDING_APPROVAL: 'b-pending_approval',
  AWAITING_EXPERT: 'b-pending_approval', DOCS_PENDING: 'b-pending_approval',
  waiting_for_input: 'b-pending_approval', review: 'b-pending_approval', overdue: 'b-pending_approval',
  // bad
  rejected: 'b-invalid', REJECTED: 'b-invalid', invalid: 'b-invalid', INVALID: 'b-invalid',
  failed: 'b-invalid', FAILED: 'b-invalid', duplicate: 'b-invalid', critical: 'b-invalid',
  cancelled: 'b-invalid', disabled: 'b-invalid',
};

/** Consistent status badge across the five applications. */
export function StatusBadge({ value }) {
  const v = value == null ? '—' : String(value);
  return <span className={`badge ${BADGE_MAP[v] || 'b-neutral'}`}>{v}</span>;
}

export function Toolbar({ children }) {
  return <div className="co-toolbar">{children}</div>;
}

export function Field({ label, children, hint }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <small className="co-hint">{hint}</small>}
    </div>
  );
}

/** 404 inside an application: routes back to the app's own dashboard. */
export function NotFound({ appHome, appLabel }) {
  return (
    <div className="co-notfound card">
      <h2>Page not found</h2>
      <p className="muted">This {appLabel} route does not exist.</p>
      <Link className="btn primary" to={appHome}>Back to dashboard</Link>
    </div>
  );
}

/** Honest "backend dependency missing" panel for interfaces kept ready. */
export function DependencyNote({ children }) {
  return (
    <div className="banner info">
      {IC.shield}
      <div>{children}</div>
    </div>
  );
}
