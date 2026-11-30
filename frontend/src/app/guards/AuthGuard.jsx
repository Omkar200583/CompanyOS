import React from 'react';
import { Navigate } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import { appConfig } from '../../modules/roles.js';

/**
 * Authentication guard for the five independent applications. Requires a
 * restored JWT session; unauthenticated visitors land on that application's
 * own login screen. Brand-new accounts without a company tenant go through
 * the existing company bootstrap flow at the root.
 */
export default function AuthGuard({ app, children }) {
  const { state } = useStore();
  const conf = appConfig(app);
  // Wait for the stored session to be restored (/auth/me) before deciding —
  // otherwise a page refresh on a dashboard bounces to the login screen.
  if (!state.booted) return <div className="view active"><div className="view-body"><div className="empty">Loading your workspace…</div></div></div>;
  if (!state.user) return <Navigate to={(conf && conf.login) || '/'} replace />;
  if (state.needsCompany) return <Navigate to="/" replace />;
  return children;
}
