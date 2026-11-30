import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { CompanyModel } from '../../models/company.model.js';
import { DepartmentCaseModel, type DepartmentKey } from '../../models/department-case.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { emitNotification } from '../../services/notification.service.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export const departmentsRouter = Router();

const DEPARTMENTS: DepartmentKey[] = [
  'FINANCE_ACCOUNTING',
  'TAX_OPERATIONS',
  'LEGAL_COMPLIANCE',
  'INSURANCE_CLAIMS',
  'RECRUITMENT_HR',
  'CUSTOMER_SUPPORT',
  'BUSINESS_OPERATIONS',
];

const DEPARTMENT_CODE_MAP: Record<string, DepartmentKey> = {
  ACCOUNTING: 'FINANCE_ACCOUNTING',
  FINANCE_ACCOUNTING: 'FINANCE_ACCOUNTING',
  TAX: 'TAX_OPERATIONS',
  TAX_PREPARATION: 'TAX_OPERATIONS',
  TAX_OPERATIONS: 'TAX_OPERATIONS',
  GST_COMPLIANCE: 'LEGAL_COMPLIANCE',
  LEGAL_COMPLIANCE: 'LEGAL_COMPLIANCE',
  INSURANCE: 'INSURANCE_CLAIMS',
  INSURANCE_CLAIMS: 'INSURANCE_CLAIMS',
  RECRUITMENT: 'RECRUITMENT_HR',
  RECRUITMENT_HR: 'RECRUITMENT_HR',
  CUSTOMER_SUPPORT: 'CUSTOMER_SUPPORT',
  PAYROLL_HR: 'BUSINESS_OPERATIONS',
  VENDOR_MANAGEMENT: 'BUSINESS_OPERATIONS',
  FINANCIAL_ADVISORY: 'BUSINESS_OPERATIONS',
  CLIENT_MANAGEMENT: 'BUSINESS_OPERATIONS',
  BUSINESS_OPERATIONS: 'BUSINESS_OPERATIONS',
};

const DEPT_TO_AI_DOMAIN: Record<DepartmentKey, string> = {
  FINANCE_ACCOUNTING: 'ACCOUNTING',
  TAX_OPERATIONS: 'TAX_GST',
  LEGAL_COMPLIANCE: 'LEGAL_DOCUMENTS',
  INSURANCE_CLAIMS: 'INSURANCE',
  RECRUITMENT_HR: 'RECRUITMENT',
  CUSTOMER_SUPPORT: 'CUSTOMER_SUPPORT',
  BUSINESS_OPERATIONS: 'PAYROLL',
};

function normalizeDepartment(raw?: string): DepartmentKey | undefined {
  if (!raw) return undefined;
  return DEPARTMENT_CODE_MAP[raw.toUpperCase().trim()];
}

const createCaseSchema = z.object({
  clientCompanyId: z.string().min(1).optional(),
  department: z.string().min(2).max(60),
  title: z.string().min(2).max(200),
  summary: z.string().min(2).max(2000).optional(),
  description: z.string().min(2).max(2000).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional().default('medium'),
  amountPaise: z.number().int().min(0).optional().default(0),
  requiresHumanApproval: z.boolean().optional().default(false),
  metadata: z.record(z.unknown()).optional().default({}),
});

const resolveCaseSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'RESOLVED']).optional().default('RESOLVED'),
  resolutionNotes: z.string().min(2).max(2000),
});

function resolveScope(req: AuthedRequest) {
  const user = req.user!;
  if (user.role === 'CLIENT_ADMIN' || user.role === 'CLIENT_USER') {
    if (!user.companyId || !user.firmId) {
      throw new ForbiddenError('Client account is not bound to a firm and client organization.');
    }
    return { firmId: user.firmId, clientCompanyId: user.companyId, isClientUser: true };
  }
  if (!user.companyId) {
    throw new ForbiddenError('Firm membership is required.');
  }
  return { firmId: user.firmId || user.companyId, clientCompanyId: null as string | null, isClientUser: false };
}

departmentsRouter.use(['/departments', '/departments/*'], requireAuth, requireCompany);

departmentsRouter.get(
  '/departments',
  asyncHandler(async (req: Request, res: Response) => {
    const authedReq = req as AuthedRequest;
    const scope = resolveScope(authedReq);
    const filter: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.isClientUser && scope.clientCompanyId) {
      filter.clientCompanyId = scope.clientCompanyId;
    } else if (typeof authedReq.query.clientCompanyId === 'string' && authedReq.query.clientCompanyId.trim()) {
      filter.clientCompanyId = authedReq.query.clientCompanyId.trim();
    }
    const dept = normalizeDepartment(typeof authedReq.query.department === 'string' ? authedReq.query.department : undefined);
    if (dept) filter.department = dept;

    const cases = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, departments: DEPARTMENTS, cases });
  }),
);

departmentsRouter.get(
  '/departments/:department/cases',
  asyncHandler(async (req: Request, res: Response) => {
    const authedReq = req as AuthedRequest;
    const scope = resolveScope(authedReq);
    const dept = normalizeDepartment(req.params.department);
    const filter: Record<string, unknown> = { firmId: scope.firmId };
    if (dept) filter.department = dept;
    if (scope.isClientUser && scope.clientCompanyId) {
      filter.clientCompanyId = scope.clientCompanyId;
    }
    const cases = await DepartmentCaseModel.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, department: req.params.department, cases });
  }),
);

departmentsRouter.post(
  '/departments/cases',
  validate(createCaseSchema, 'body'),
  asyncHandler(async (req: Request, res: Response) => {
    const authedReq = req as AuthedRequest;
    const scope = resolveScope(authedReq);
    const body = authedReq.body as z.infer<typeof createCaseSchema>;
    const normalizedDept = normalizeDepartment(body.department) ?? 'BUSINESS_OPERATIONS';
    const summaryText = body.summary ?? body.description ?? body.title;

    let targetClientId = scope.isClientUser ? scope.clientCompanyId! : body.clientCompanyId;
    if (!targetClientId) {
      const fallbackClient = await CompanyModel.findOne({ firmId: scope.firmId, tenantType: 'client' }).lean();
      targetClientId = fallbackClient ? String(fallbackClient._id) : scope.firmId;
    } else if (targetClientId !== scope.firmId) {
      const clientOrg = await CompanyModel.findOne({
        _id: targetClientId,
        firmId: scope.firmId,
        tenantType: 'client',
      }).lean();
      if (!clientOrg) {
        throw new NotFoundError('Client organization not found in this firm.');
      }
    }

    const needsApproval =
      body.requiresHumanApproval ||
      body.amountPaise >= 10000000 ||
      ['TAX_OPERATIONS', 'LEGAL_COMPLIANCE', 'INSURANCE_CLAIMS'].includes(normalizedDept);

    const reqCode = body.department.toUpperCase().trim();
    const serviceDomain = reqCode.includes('PAYROLL') ? 'PAYROLL' : DEPT_TO_AI_DOMAIN[normalizedDept];
    let aiExecution: Record<string, unknown> | null = null;
    try {
      const exec = await aiEngine.executeAgent(scope.firmId, authedReq.user!.id, {
        request: `${body.title}: ${summaryText}`,
        clientCompanyId: targetClientId,
        serviceDomain,
        domainPayload: {
          ...body.metadata,
          department: normalizedDept,
          requestedDepartmentCode: body.department,
          amountPaise: body.amountPaise,
        },
      });
      aiExecution = {
        executionId: exec.executionId,
        status: exec.status,
        result: exec.result ?? null,
      };
    } catch (err) {
      // Never swallow silently: record WHY the AI step did not run so the
      // case remains auditable (AI unavailable, invalid domain, timeout...).
      const reason = err instanceof Error ? err.message : 'AI Engine unavailable';
      logger.warn({ err: reason, department: normalizedDept }, 'department case AI execution failed');
      aiExecution = null;
    }

    const record = await DepartmentCaseModel.create({
      firmId: scope.firmId,
      clientCompanyId: targetClientId,
      department: normalizedDept,
      title: body.title,
      summary: summaryText,
      status: needsApproval ? 'PENDING_APPROVAL' : 'IN_REVIEW',
      priority: body.priority,
      amountPaise: body.amountPaise,
      requiresHumanApproval: needsApproval,
      metadata: {
        ...body.metadata,
        requestedDepartmentCode: body.department,
        serviceDomain,
        ...(aiExecution ? { aiExecution } : {}),
      },
      createdBy: authedReq.user!.id,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: authedReq.user!.id, email: authedReq.user!.email, role: authedReq.user!.role },
      action: 'department_case.created',
      resourceType: 'department_case',
      resourceId: String(record._id),
      metadata: { department: normalizedDept, clientCompanyId: targetClientId, status: record.status },
    });

    if (needsApproval) {
      await emitNotification({
        firmId: scope.firmId,
        clientCompanyId: targetClientId,
        recipientScope: 'firm',
        type: 'SLA_BREACH',
        severity: 'warning',
        title: `[${body.department}] Approval required: ${body.title}`,
        message: summaryText,
        dedupeKey: `dept-case-approval:${String(record._id)}`,
      });
    }

    res.status(201).json({ ok: true, case: record });
  }),
);

departmentsRouter.patch(
  '/departments/cases/:caseId/resolve',
  requireRole('admin', 'manager', 'accountant', 'CLIENT_ADMIN'),
  validate(resolveCaseSchema, 'body'),
  asyncHandler(async (req: Request, res: Response) => {
    const authedReq = req as AuthedRequest;
    const scope = resolveScope(authedReq);
    const { decision, resolutionNotes } = authedReq.body as z.infer<typeof resolveCaseSchema>;
    const query: Record<string, unknown> = { _id: authedReq.params.caseId, firmId: scope.firmId };
    if (scope.isClientUser && scope.clientCompanyId) {
      query.clientCompanyId = scope.clientCompanyId;
    }

    const record = await DepartmentCaseModel.findOne(query);
    if (!record) {
      throw new NotFoundError('Department case not found.');
    }

    record.status = decision;
    record.resolutionNotes = resolutionNotes;
    if (decision === 'APPROVED') {
      record.approvedBy = authedReq.user!.id;
      record.approvedAt = new Date();
    }
    await record.save();

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: authedReq.user!.id, email: authedReq.user!.email, role: authedReq.user!.role },
      action: 'department_case.resolved',
      resourceType: 'department_case',
      resourceId: String(record._id),
      metadata: { decision, department: record.department },
    });

    res.json({ ok: true, case: record });
  }),
);
