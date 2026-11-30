import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../utils/jwt.js';
import { UserModel } from '../models/user.model.js';
import { UnauthorizedError, ForbiddenError } from '../utils/errors.js';
import { canonicalRole } from '../utils/roles.util.js';
import type { IUser } from '../models/user.model.js';

export interface AuthedRequest extends Request {
  user: IUser;
}

/**
 * JWT bearer authentication. Loads the user from the database so revoked
 * (isActive=false) users and stale roles are rejected immediately.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing bearer token'));
    return;
  }
  const token = header.slice(7).trim();
  let payload;
  try {
    payload = verifyToken(token);
  } catch (error) {
    next(error);
    return;
  }
  UserModel.findById(payload.sub)
    .then((user) => {
      if (!user || !user.isActive) {
        next(new UnauthorizedError('User not found or deactivated'));
        return;
      }
      // A password change/reset ends every session issued before it, at
      // millisecond precision. Tokens without issuedAtMs (legacy) fall back
      // to the second-granularity iat comparison (fail-closed).
      if (user.passwordChangedAt) {
        const issuedAtMs =
          typeof payload.issuedAtMs === 'number' ? payload.issuedAtMs : (payload.iat ?? 0) * 1000;
        if (issuedAtMs < user.passwordChangedAt.getTime()) {
          next(new UnauthorizedError('Your password was changed. Sign in again.'));
          return;
        }
      }
      // Canonicalize the role IN MEMORY (no DB write here): databases created
      // by older versions may hold case variants ('ADMIN'), which previously
      // made requireRole and every downstream comparison fail (403 walls).
      // Login persists the healed canonical role on its next user.save().
      user.role = (canonicalRole(user.role) ?? user.role) as typeof user.role;
      (req as AuthedRequest).user = user;
      next();
    })
    .catch(next);
}

/** Company-scoped routes require the user to belong to a company. */
export function requireCompany(req: Request, _res: Response, next: NextFunction): void {
  const user = (req as AuthedRequest).user;
  if (!user?.companyId) {
    next(new ForbiddenError('You do not belong to a company. Create one first.'));
    return;
  }
  next();
}
