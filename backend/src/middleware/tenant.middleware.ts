import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../utils/errors.js';
import type { AuthedRequest } from './auth.middleware.js';

export interface TenantScope {
  firmId: string;
  companyId: string;
  clientCompanyId: string | null;
  isClientRole: boolean;
  userId: string;
  role: string;
}

export function extractTenantScope(req: Request): TenantScope {
  const user = (req as AuthedRequest).user;
  if (!user || !user.companyId) {
    throw new ForbiddenError('Tenant company scope is required');
  }
  const roleUpper = String(user.role).toUpperCase();
  const isClientRole = roleUpper === 'CLIENT_ADMIN' || roleUpper === 'CLIENT_USER';
  return {
    firmId: user.firmId || user.companyId,
    companyId: user.companyId,
    clientCompanyId: isClientRole ? user.companyId : null,
    isClientRole,
    userId: String(user._id),
    role: user.role,
  };
}

export function requireTenantScope(req: Request, _res: Response, next: NextFunction): void {
  try {
    (req as Request & { tenant?: TenantScope }).tenant = extractTenantScope(req);
    next();
  } catch (err) {
    next(err);
  }
}
