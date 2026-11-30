/**
 * Canonical role strings — the single source of truth for role comparison.
 *
 * WHY THIS EXISTS
 * ---------------
 * Databases created by earlier versions of the app (or direct writes) can
 * hold role strings whose CASE differs from the current canonical enum
 * ('admin', 'manager', ... lowercase firm staff; 'CLIENT_ADMIN',
 * 'EXPERT_REVIEWER', 'VENDOR' ... uppercase personas). The codebase itself
 * carries evidence of that history: allow-lists that list BOTH 'vendor' and
 * 'VENDOR', both 'reviewer' and 'EXPERT_REVIEWER'.
 *
 * A legacy-cased role locked a legitimate admin out completely:
 *   - login failed with 400 (mongoose enum validation on the user.save()
 *     inside login), or
 *   - when login succeeded, every admin endpoint returned 403
 *     (requireRole exact match) and the admin application bounced the user
 *     (frontend exact-string role checks) — "no access and no data".
 *
 * RULES
 *  - canonicalRole() maps CASE VARIANTS OF THE SAME ROLE only
 *    ('ADMIN' -> 'admin', 'client_admin' -> 'CLIENT_ADMIN'). It NEVER maps
 *    between different roles and never grants anything the record did not
 *    already intend.
 *  - Unknown strings are returned unchanged (never guess, never widen).
 */

const UPPER_TO_CANONICAL: Readonly<Record<string, string>> = {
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

/** Map any casing variant of a role to its canonical enum string. */
export function canonicalRole(role: unknown): string | undefined {
  if (typeof role !== 'string') return undefined;
  const trimmed = role.trim();
  if (!trimmed) return undefined;
  return UPPER_TO_CANONICAL[trimmed.toUpperCase()] ?? trimmed;
}
