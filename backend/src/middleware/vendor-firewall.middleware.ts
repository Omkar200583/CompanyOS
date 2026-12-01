import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../utils/jwt.js';
import { canonicalRole } from '../utils/roles.util.js';
import { ForbiddenError } from '../utils/errors.js';

/**
 * Vendor accounts belong to the firm (their companyId is the firm id), so the
 * many firm-scoped routes that only check requireAuth + requireCompany
 * (approvals, invoices, finance, agent executions, reports, recruitment,
 * support, departments ...) would otherwise return FIRM-WIDE data to a vendor.
 *
 * This guard runs before every router. A request that carries a valid token
 * whose role is VENDOR may only reach the paths the vendor portal really uses.
 * Everything else answers 403. Requests with no/invalid token are passed
 * through untouched so public routes and the normal 401 handling still work.
 */
export const VENDOR_ALLOWED_PATHS: RegExp[] = [
  /^\/vendor(\/|$)/,
  /^\/auth(\/|$)/,
  /^\/notifications(\/|$)/,
  /^\/firm-ops\/overview\/?$/, // already filtered to the caller's own vendorId
];

export function vendorFirewall(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    next();
    return;
  }
  let role: string | undefined;
  try {
    role = canonicalRole(verifyToken(header.slice(7).trim()).role);
  } catch {
    next();
    return;
  }
  if (role !== 'VENDOR' || VENDOR_ALLOWED_PATHS.some((re) => re.test(req.path))) {
    next();
    return;
  }
  next(new ForbiddenError('Vendor accounts can only use the vendor portal'));
}
