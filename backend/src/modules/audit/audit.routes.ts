import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { AuditLogModel } from '../../models/audit-log.model.js';

export const auditRouter = Router();

/**
 * GET /api/v1/audit-logs (admin/manager) — tenant-scoped audit trail.
 * Filters: action, resourceType, resourceId, limit, offset.
 */
auditRouter.get('/audit-logs', requireAuth, requireCompany, requireRole('admin', 'manager'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const filter: Record<string, unknown> = { companyId: user.companyId };
  if (req.query.action) filter.action = req.query.action;
  if (req.query.resourceType) filter.resourceType = req.query.resourceType;
  if (req.query.resourceId) filter.resourceId = req.query.resourceId;
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const offset = Number(req.query.offset) || 0;
  const total = await AuditLogModel.countDocuments(filter);
  const logs = await AuditLogModel.find(filter).sort({ createdAt: -1 }).limit(limit).skip(offset);
  res.json({ ok: true, total, count: logs.length, limit, offset, logs });
}));
