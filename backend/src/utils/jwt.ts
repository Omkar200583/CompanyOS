import jwt from 'jsonwebtoken';
import { jwtSecret, env } from '../config/env.js';
import { UnauthorizedError } from './errors.js';

export interface JwtPayload {
  sub: string; // user id
  companyId: string | null;
  role: string;
  /** Millisecond-precision issue time — used for exact session invalidation after a password change/reset. */
  issuedAtMs?: number;
  /** Added by jsonwebtoken on sign (seconds since epoch). */
  iat?: number;
}

export function signToken(payload: JwtPayload): string {
  if (!jwtSecret) {
    throw new UnauthorizedError('JWT secret is not configured');
  }
  return jwt.sign({ ...payload, issuedAtMs: Date.now() }, jwtSecret, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

export function verifyToken(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, jwtSecret) as JwtPayload;
    if (!decoded.sub) throw new Error('missing subject');
    return decoded;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }
}
