import type { NextFunction, Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { serviceSecret } from '../config/env.js';
import { UnauthorizedError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Service-to-service authentication: the Node.js backend must present the
 * shared AI_ENGINE_SECRET in the "x-service-secret" header. Constant-time
 * comparison (via SHA-256 digests) prevents timing attacks. The AI Engine is
 * NEVER exposed to public clients directly.
 */
export function requireServiceSecret(req: Request, _res: Response, next: NextFunction): void {
  const provided = req.header('x-service-secret');
  if (!serviceSecret) {
    logger.error('AI Engine service secret is not configured');
    next(new UnauthorizedError('AI Engine service secret is not configured'));
    return;
  }
  if (!provided) {
    next(new UnauthorizedError('Missing x-service-secret header'));
    return;
  }
  const providedDigest = createHash('sha256').update(provided).digest();
  const expectedDigest = createHash('sha256').update(serviceSecret).digest();
  if (!timingSafeEqual(providedDigest, expectedDigest)) {
    next(new UnauthorizedError('Invalid service secret'));
    return;
  }
  next();
}
