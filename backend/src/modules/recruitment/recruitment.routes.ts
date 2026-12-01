import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { DepartmentCaseModel } from '../../models/department-case.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';

export const recruitmentRouter = Router();

recruitmentRouter.get(
  '/recruitment/pipeline',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const filter: Record<string, unknown> = { firmId: scope.firmId, department: 'RECRUITMENT_HR' };
    if (scope.isClientRole) filter.clientCompanyId = scope.companyId;
    const candidates = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, candidates });
  }),
);

recruitmentRouter.post(
  '/recruitment/candidates',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const { candidateName, roleTitle, matchScore, interviewSlot } = req.body || {};
    if (!candidateName || !roleTitle) throw new BadRequestError('candidateName and roleTitle are required');

    const candidate = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: scope.companyId,
      department: 'RECRUITMENT_HR',
      title: `${candidateName} — ${roleTitle}`,
      summary: `AI Resume Match: ${matchScore ?? 90}% | Interview: ${interviewSlot || 'Pending Scheduling'}`,
      status: 'PENDING_APPROVAL',
      priority: 'medium',
      requiresHumanApproval: true,
      metadata: { candidateName, roleTitle, matchScore: matchScore ?? 90, interviewSlot: interviewSlot || 'TBD' },
      createdBy: scope.userId,
    });
    res.status(201).json({ ok: true, candidate });
  }),
);

recruitmentRouter.post(
  '/recruitment/candidates/:id/decision',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'CLIENT_ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const user = (req as AuthedRequest).user;
    const decision = req.body?.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
    const record = await DepartmentCaseModel.findOne({
      _id: req.params.id,
      firmId: scope.firmId,
      department: 'RECRUITMENT_HR',
    });
    if (!record) throw new NotFoundError('Candidate record not found');

    record.status = decision;
    record.approvedBy = scope.userId;
    record.approvedAt = new Date();
    record.resolutionNotes = req.body?.notes || `Human hiring decision: ${decision}`;
    await record.save();

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: scope.userId, email: user.email, role: user.role },
      action: `recruitment.candidate_${decision.toLowerCase()}`,
      resourceType: 'department_case',
      resourceId: String(record._id),
    });

    res.json({ ok: true, candidate: record });
  }),
);
