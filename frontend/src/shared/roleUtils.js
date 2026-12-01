/**
 * Role-string normalization — single source of truth for the frontend.
 *
 * WHY THIS EXISTS
 * ---------------
 * Databases created by older versions of the app can hold role strings whose
 * CASE differs from the current enum ('ADMIN' instead of 'admin'). The
 * backend now canonicalizes roles on login and on every authenticated
 * request, but the frontend still compares `user.role` against exact strings
 * in many places (AdminLogin, RoleGuard allow-lists, personaFor). Normalizing
 * the session user ONCE at the API boundary makes every existing comparison
 * safe, and the guards below stay case-insensitive as defence in depth.
 *
 * RULES
 *  - Case variants of the SAME role only ('ADMIN' -> 'admin'). Never maps
 *    between different roles, never grants anything new.
 *  - Unknown strings pass through unchanged.
 *  - 'reviewer' and 'EXPERT_REVIEWER' are DIFFERENT roles — never merged.
 */

const UPPER_TO_CANONICAL = {
  ADMIN: 'admin',
  MANAGER: 'manager',
  ACCOUNTANT: 'accountant',
  REVIEWER: 'reviewer',
  VIEWER: 'viewer',
  CLIENT_ADMIN: 'CLIENT_ADMIN',
  CLIENT_USER: 'CLIENT_USER',
  EXPERT_REVIEWER: 'EXPERT_REVIEWER',
  VENDOR: 'VENDOR',
};

export function normalizeRole(role) {
  if (typeof role !== 'string') return role;
  const trimmed = role.trim();
  return UPPER_TO_CANONICAL[trimmed.toUpperCase()] ?? trimmed;
}

/** Wrap every session user from the API before it is stored in state. */
export function normalizeUser(user) {
  if (!user || typeof user !== 'object') return user;
  const role = normalizeRole(user.role);
  return role === user.role ? user : { ...user, role };
}

/** Case-safe role check; accepts a user object OR a bare role string. */
export function hasRole(userOrRole, ...allowed) {
  const actual =
    typeof userOrRole === 'string' ? normalizeRole(userOrRole) : normalizeRole(userOrRole?.role);
  if (!actual) return false;
  return allowed.some((a) => normalizeRole(a) === actual);
}
