import React from 'react';
import { Navigate } from 'react-router-dom';
import IC from '../../components.jsx';
import { personaFor, canAccessWorkspace } from '../../modules/roles.js';

/**
 * Legacy workspace homes for the /app/workspace/* routes. Redirects from the
 * legacy workspaces stay inside the legacy area — the new independent
 * applications (/admin /user /employee /manager /vendor) redirect among
 * themselves via RoleGuard.
 */
const LEGACY_WORKSPACE_HOME = {
  CUSTOMER: '/app/workspace/customer',
  ADMIN: '/app/workspace/admin',
  EMPLOYEE: '/app/workspace/employee',
  MANAGER: '/app/workspace/manager',
  VENDOR: '/app/workspace/vendor',
};

export function legacyHomeFor(user) {
  const persona = personaFor(user);
  return (persona && LEGACY_WORKSPACE_HOME[persona.key]) || '/app/overview';
}

/**
 * Route guard for role workspaces. Renders children only when the signed-in
 * user's role is allowed on the path; otherwise redirects to the user's own
 * workspace home (or the auth landing when not signed in).
 */
export function RoleWorkspaceGuard({ path, user, booted, connected, children }) {
  if (!booted) return <SplashOrBlank />;
  if (!connected || !user) return <Navigate to="/" replace />;
  if (!canAccessWorkspace(path, user)) {
    return <Navigate to={legacyHomeFor(user)} replace />;
  }
  return children;
}

function SplashOrBlank() {
  return (
    <div className="view active">
      <div className="view-body">
        <div className="empty">{IC.refresh} Loading your workspace…</div>
      </div>
    </div>
  );
}

/** Denied banner used inside dashboards when a section is role-restricted. */
export function RoleDenied({ need }) {
  return (
    <div className="banner info">
      {IC.shield}
      <div>
        This section requires the <b>{need}</b> role. Your account does not have it — the data below is hidden rather
        than mocked.
      </div>
    </div>
  );
}
