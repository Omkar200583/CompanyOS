import React from 'react';
import { Navigate } from 'react-router-dom';
import { useStore } from '../../store.jsx';
import { appConfig, canAccessRoleApp, homeFor } from '../../modules/roles.js';

/**
 * Role authorization guard for the five independent applications. A user may
 * only enter the application their backend role owns; anyone else is
 * redirected to their own application home (or the role overview for
 * unrestricted viewer accounts). This mirrors — never replaces — the
 * backend's server-side authorization on every API call.
 */
export default function RoleGuard({ app, children }) {
  const { state } = useStore();
  const conf = appConfig(app);
  if (!canAccessRoleApp(app, state.user)) {
    return <Navigate to={homeFor(state.user)} replace />;
  }
  return children;
}
