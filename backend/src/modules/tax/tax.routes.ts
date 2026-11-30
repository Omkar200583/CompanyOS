import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { DepartmentCaseModel } from '../../models/department-case.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const taxRouter = Router();

taxRouter.get(
  '/tax/filings',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter: Record<string, unknown> = { firmId: scope.firmId, department: 'TAX_OPERATIONS' };
    if (scope.isClientRole) filter.clientCompanyId = scope.companyId;
    const filings = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, filings });
  }),
);

taxRouter.post(
  '/tax/compute',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const grossIncome = Math.max(0, Number(req.body?.grossIncome) || 0);
    const deductions = Math.max(0, Number(req.body?.deductions) || 0);
    const tdsPaid = Math.max(0, Number(req.body?.tdsPaid) || 0);
    const effectiveRate = Number(req.body?.effectiveRate) || 0.2517;

    const taxableIncome = Math.max(0, grossIncome - deductions);
    const estimatedLiability = Math.round(taxableIncome * effectiveRate);
    const netPayable = Math.max(0, estimatedLiability - tdsPaid);

    res.json({
      ok: true,
      deterministic: true,
      grossIncome,
      deductions,
      taxableIncome,
      estimatedLiability,
      tdsPaid,
      netPayable,
      filingGate: 'REQUIRES_AUTHORIZED_PROFESSIONAL_SIGN_OFF',
    });
  }),
);

taxRouter.post(
  '/tax/filings',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const user = (req as AuthedRequest).user;
    const { title, summary, grossIncome, deductions, tdsPaid } = req.body || {};
    if (!title) throw new BadRequestError('Tax filing title is required');

    const taxableIncome = Math.max(0, (Number(grossIncome) || 0) - (Number(deductions) || 0));
    const estimatedLiability = Math.round(taxableIncome * 0.2517);

    const filing = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: scope.companyId,
      department: 'TAX_OPERATIONS',
      title,
      summary: summary || `Tax return preparation (Taxable: INR ${taxableIncome}, Est. Tax: INR ${estimatedLiability})`,
      status: 'PENDING_APPROVAL',
      priority: 'high',
      amountPaise: estimatedLiability * 100,
      requiresHumanApproval: true,
      metadata: { grossIncome, deductions, tdsPaid, taxableIncome, estimatedLiability, authorizedFiling: false },
      createdBy: scope.userId,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: scope.userId, email: user.email, role: user.role },
      action: 'tax.filing_prepared',
      resourceType: 'department_case',
      resourceId: String(filing._id),
    });

    res.status(201).json({ ok: true, filing });
  }),
);

taxRouter.post(
  '/tax/filings/:id/authorize',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant', 'EXPERT_REVIEWER'),
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const user = (req as AuthedRequest).user;
    if (!req.body?.authorizedByProfessional) {
      throw new ForbiddenError('Explicit licensed tax professional authorization is required before filing.');
    }
    const filing = await DepartmentCaseModel.findOne({
      _id: req.params.id,
      firmId: scope.firmId,
      department: 'TAX_OPERATIONS',
    });
    if (!filing) throw new NotFoundError('Tax filing record not found');

    filing.status = 'APPROVED';
    filing.approvedBy = scope.userId;
    filing.approvedAt = new Date();
    filing.resolutionNotes = req.body?.notes || 'Authorized by licensed tax professional';
    filing.metadata = { ...(filing.metadata || {}), authorizedFiling: true, authorizedBy: user.email };
    await filing.save();

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: scope.userId, email: user.email, role: user.role },
      action: 'tax.filing_authorized',
      resourceType: 'department_case',
      resourceId: String(filing._id),
    });

    res.json({ ok: true, filing });
  }),
);
