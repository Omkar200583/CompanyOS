import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany } from '../../middleware/auth.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { DepartmentCaseModel } from '../../models/department-case.model.js';
import { PolicyModel } from '../../models/policy.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError } from '../../utils/errors.js';

export const complianceRouter = Router();

complianceRouter.get(
  '/compliance/overview',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter: Record<string, unknown> = { firmId: scope.firmId, department: 'LEGAL_COMPLIANCE' };
    if (scope.isClientRole) filter.clientCompanyId = scope.companyId;
    const [checks, policies] = await Promise.all([
      DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean(),
      PolicyModel.find({ companyId: scope.firmId }).lean(),
    ]);
    res.json({
      ok: true,
      metrics: {
        totalChecks: checks.length,
        pendingReview: checks.filter((c) => c.status === 'PENDING_APPROVAL').length,
        verified: checks.filter((c) => c.status === 'APPROVED' || c.status === 'RESOLVED').length,
        activePolicies: policies.length,
      },
      checks,
      policies,
    });
  }),
);

complianceRouter.post(
  '/compliance/checks',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const { title, summary, deadline, riskLevel } = req.body || {};
    if (!title) throw new BadRequestError('Compliance check title is required');
    const check = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: scope.companyId,
      department: 'LEGAL_COMPLIANCE',
      title,
      summary: summary || `Regulatory mandate (${riskLevel || 'Low'} risk)`,
      status: riskLevel === 'High' ? 'PENDING_APPROVAL' : 'IN_REVIEW',
      priority: riskLevel === 'High' ? 'high' : 'medium',
      requiresHumanApproval: riskLevel === 'High',
      metadata: { deadline: deadline || 'Monthly', riskLevel: riskLevel || 'Low' },
      createdBy: scope.userId,
    });
    res.status(201).json({ ok: true, check });
  }),
);
