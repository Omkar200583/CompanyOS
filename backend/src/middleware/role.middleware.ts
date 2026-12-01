import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../utils/errors.js';
import { canonicalRole } from '../utils/roles.util.js';
import type { AuthedRequest } from './auth.middleware.js';
import type { UserRole } from '../models/user.model.js';

const ROLE_RANK: Record<UserRole, number> = {
  viewer: 0,
  CLIENT_USER: 0,
  VENDOR: 0,
  accountant: 1,
  EXPERT_REVIEWER: 1,
  manager: 2,
  CLIENT_ADMIN: 2,
  admin: 3,
};

export function getRoleRank(role: UserRole): number {
  return ROLE_RANK[role] ?? 0;
}

/** RBAC: requires the user's role to match one of the allowed roles. */
export function requireRole(...allowed: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = (req as AuthedRequest).user;
    if (!user) {
      next(new ForbiddenError('Authentication required'));
      return;
    }
    // Both sides canonicalized: a legacy-cased role string in the database
    // ('ADMIN' from an older version) must never lock a legitimate role out —
    // and must never match a DIFFERENT role either (case variants of the
    // same role only).
    const actual = canonicalRole(user.role);
    const ok = allowed.some((a) => canonicalRole(a) === actual);
    if (!ok) {
      next(new ForbiddenError(`Requires role: ${allowed.join(' or ')}`));
      return;
    }
    next();
  };
}
