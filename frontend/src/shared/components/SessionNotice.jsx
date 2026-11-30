import React from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import { personaFor, homeFor } from '../../modules/roles.js';

/**
 * Shown on a portal's sign-in / sign-up screen when the browser already holds
 * a session for a DIFFERENT account (for example an admin who then opens the
 * customer portal). Instead of silently bouncing to the other account's
 * dashboard, the visitor sees who they are signed in as and can sign out or
 * simply sign in here (which replaces the session).
 */
export default function SessionNotice() {
  const { state, actions } = useStore();
  const user = state.user;
  if (!user || state.needsCompany) return null;
  const persona = personaFor(user);
  return (
    <div className="banner info" role="status" style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 12.5 }}>
        You are currently signed in as <b>{user.email}</b>
        {persona ? <> ({persona.label})</> : null}. Signing in here switches to the account you enter.{' '}
        <Link to={homeFor(user)}>Open my dashboard</Link> ·{' '}
        <a href="#signout" onClick={(e) => { e.preventDefault(); actions.logout(); }}>Sign out</a>
      </div>
    </div>
  );
}
