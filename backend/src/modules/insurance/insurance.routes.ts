import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany } from '../../middleware/auth.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { DepartmentCaseModel } from '../../models/department-case.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError } from '../../utils/errors.js';

export const insuranceRouter = Router();

insuranceRouter.get(
  '/insurance/claims',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter: Record<string, unknown> = { firmId: scope.firmId, department: 'INSURANCE_CLAIMS' };
    if (scope.isClientRole) filter.clientCompanyId = scope.companyId;
    const claims = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, claims });
  }),
);

insuranceRouter.post(
  '/insurance/claims',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const { policyNumber, claimant, amountPaise, missingDocuments } = req.body || {};
    if (!policyNumber) throw new BadRequestError('policyNumber is required');
    const missing = Array.isArray(missingDocuments) ? missingDocuments : [];
    const claim = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: scope.companyId,
      department: 'INSURANCE_CLAIMS',
      title: `Policy ${policyNumber} — ${claimant || 'Corporate Claim'}`,
      summary: missing.length ? `Missing documents: ${missing.join(', ')}` : 'Policy verified & eligible for assessment',
      status: 'PENDING_APPROVAL',
      priority: 'high',
      amountPaise: Math.max(0, Math.round(Number(amountPaise) || 0)),
      requiresHumanApproval: true,
      metadata: { policyNumber, claimant, eligibility: 'Eligible', missingDocuments: missing },
      createdBy: scope.userId,
    });
    res.status(201).json({ ok: true, claim });
  }),
);
