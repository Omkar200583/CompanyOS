import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { SlaPolicyModel } from '../../models/sla-policy.model.js';
import { computeClientValueReport, listFirmClientValueReports } from '../../services/client-value.service.js';
import { evaluateAndEmitSlaBreaches, getSlaComplianceReport } from '../../services/sla-monitor.service.js';
import { getDocumentCollectionStatus, triggerMissingDocumentReminders } from '../../services/doc-collection.service.js';
import { RecurringTaskModel } from '../../models/recurring-task.model.js';
import { computeNextRunDate, executeRecurringTask, runDueRecurringTasksForFirm } from '../../services/operations-automation.service.js';
import { getRetentionSummary, triggerRenewalNotifications } from '../../services/retention.service.js';
import { generateBusinessInsights } from '../../services/business-insights.service.js';
import { EscalationCaseModel } from '../../models/escalation-case.model.js';
import { createEscalationCase, resolveEscalationCase } from '../../services/escalation.service.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { CompanyModel } from '../../models/company.model.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const phase3Router = Router();

async function assertClientBelongsToFirm(firmId: string, clientCompanyId: string | null): Promise<void> {
  if (!clientCompanyId) return;
  const clientCompany = await CompanyModel.findOne({
    _id: clientCompanyId,
    firmId,
    tenantType: 'client',
  }).lean();
  if (!clientCompany) {
    throw new NotFoundError('Client organization not found in this firm.');
  }
}

function resolveTenantScope(req: AuthedRequest, requestedClientId?: string | null) {
  const isClientUser = req.user?.role === 'CLIENT_ADMIN' || req.user?.role === 'CLIENT_USER';
  const effectiveFirmId = (isClientUser ? req.user?.firmId : req.user?.companyId) ?? req.user?.companyId ?? '';
  const effectiveClientId = isClientUser
    ? req.user?.companyId ?? req.user?.firmId ?? ''
    : requestedClientId ?? null;

  if (isClientUser && requestedClientId && requestedClientId !== effectiveClientId) {
    throw new ForbiddenError('Cannot access another client organization.');
  }

  return {
    isClientUser,
    firmId: effectiveFirmId,
    clientCompanyId: effectiveClientId,
  };
}

const slaPolicySchema = z.object({
  serviceDomain: z
    .enum([
      'ALL',
      'ACCOUNTING',
      'TAX_GST',
      'LEGAL_DOCUMENTS',
      'PAYROLL',
      'INSURANCE',
      'RECRUITMENT',
      'COMPLIANCE',
      'CUSTOMER_SUPPORT',
      'CLIENT_SUCCESS',
      'INVOICE_PROCESSING',
      'FINANCIAL_REPORTING',
    ])
    .default('ALL'),
  policyName: z.string().min(2).max(160),
  targetTurnaroundHours: z.number().min(1).max(2160),
  warningThresholdHours: z.number().min(1).max(720).default(4),
  escalationLevel: z.number().int().min(1).max(5).default(1),
  active: z.boolean().default(true),
});

phase3Router.get(
  '/client-value/summary',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const scope = resolveTenantScope(r, queryClientId);

    if (scope.isClientUser || scope.clientCompanyId) {
      const report = await computeClientValueReport(scope.firmId, scope.clientCompanyId!);
      res.status(200).json({ ok: true, clientValue: report, clients: [report] });
      return;
    }

    const clients = await listFirmClientValueReports(scope.firmId);
    res.status(200).json({ ok: true, clients });
  }),
);

phase3Router.get(
  '/client-value/:clientCompanyId',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const targetClientId = req.params.clientCompanyId;
    const scope = resolveTenantScope(r, targetClientId);
    if (!scope.isClientUser) {
      await assertClientBelongsToFirm(scope.firmId, targetClientId);
    }
    const clientValue = await computeClientValueReport(scope.firmId, targetClientId);
    res.status(200).json({ ok: true, clientValue });
  }),
);

phase3Router.get(
  '/sla/policies',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const policies = await SlaPolicyModel.find({ firmId: scope.firmId }).sort({ createdAt: -1 }).lean();
    res.status(200).json({ ok: true, policies });
  }),
);

phase3Router.post(
  '/sla/policies',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const parsed = slaPolicySchema.parse(req.body);
    const policy = await SlaPolicyModel.create({
      firmId: scope.firmId,
      ...parsed,
      createdBy: r.user.id,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'sla.policy.created',
      resourceType: 'sla_policy',
      resourceId: String(policy._id),
      metadata: {
        serviceDomain: policy.serviceDomain,
        targetTurnaroundHours: policy.targetTurnaroundHours,
        warningThresholdHours: policy.warningThresholdHours,
      },
    });

    res.status(201).json({ ok: true, policy });
  }),
);

phase3Router.get(
  '/sla/compliance',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const scope = resolveTenantScope(r, queryClientId);
    if (!scope.isClientUser && scope.clientCompanyId) {
      await assertClientBelongsToFirm(scope.firmId, scope.clientCompanyId);
    }
    const report = await getSlaComplianceReport(scope.firmId, scope.clientCompanyId);
    res.status(200).json({ ok: true, sla: report });
  }),
);

phase3Router.post(
  '/sla/evaluate',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const bodyClientId =
      typeof req.body?.clientCompanyId === 'string' && req.body.clientCompanyId.length > 0
        ? req.body.clientCompanyId
        : null;
    const scope = resolveTenantScope(r, bodyClientId);
    const result = await evaluateAndEmitSlaBreaches(scope.firmId, scope.clientCompanyId);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'sla.evaluated',
      resourceType: 'sla_compliance',
      resourceId: scope.clientCompanyId ?? scope.firmId,
      metadata: {
        emittedAlerts: result.emittedAlerts,
        breachedCount: result.report.breachedCount,
        slaCompliancePercent: result.report.slaCompliancePercent,
      },
    });

    res.status(200).json({ ok: true, ...result });
  }),
);
const recurringTaskSchema = z.object({
  clientCompanyId: z.string().min(1),
  serviceId: z.string().min(1),
  serviceDomain: z.enum([
    'ACCOUNTING',
    'TAX_GST',
    'LEGAL_DOCUMENTS',
    'PAYROLL',
    'INSURANCE',
    'RECRUITMENT',
    'COMPLIANCE',
    'CUSTOMER_SUPPORT',
    'CLIENT_SUCCESS',
    'INVOICE_PROCESSING',
    'FINANCIAL_REPORTING',
  ]),
  taskName: z.string().min(2).max(180),
  cadence: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'annual']).default('monthly'),
  slaHours: z.number().min(1).max(2160).default(24),
  nextRunAt: z.string().datetime().optional(),
});

// Module 3: Automated Document Collection
phase3Router.get(
  '/doc-collection/status',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const scope = resolveTenantScope(r, queryClientId);
    if (!scope.isClientUser && scope.clientCompanyId) {
      await assertClientBelongsToFirm(scope.firmId, scope.clientCompanyId);
    }
    const summary = await getDocumentCollectionStatus(scope.firmId, scope.clientCompanyId);
    res.status(200).json({ ok: true, docCollection: summary });
  }),
);

phase3Router.post(
  '/doc-collection/remind',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const bodyClientId =
      typeof req.body?.clientCompanyId === 'string' && req.body.clientCompanyId.length > 0
        ? req.body.clientCompanyId
        : null;
    const scope = resolveTenantScope(r, bodyClientId);
    const result = await triggerMissingDocumentReminders(scope.firmId, scope.clientCompanyId);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'doc_collection.reminders_sent',
      resourceType: 'document_collection',
      resourceId: scope.clientCompanyId ?? scope.firmId,
      metadata: {
        remindersSent: result.remindersSent,
        updatedToDocsPending: result.updatedToDocsPending,
      },
    });

    res.status(200).json({ ok: true, ...result });
  }),
);

// Module 4: Operations Automation & Recurring Workflows
phase3Router.get(
  '/operations/schedules',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const scope = resolveTenantScope(r, queryClientId);
    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.clientCompanyId) query.clientCompanyId = scope.clientCompanyId;
    const schedules = await RecurringTaskModel.find(query).sort({ nextRunAt: 1 }).lean();
    res.status(200).json({ ok: true, schedules });
  }),
);

phase3Router.post(
  '/operations/schedules',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const parsed = recurringTaskSchema.parse(req.body);
    const now = new Date();
    const nextRun = parsed.nextRunAt ? new Date(parsed.nextRunAt) : computeNextRunDate(now, parsed.cadence);

    const schedule = await RecurringTaskModel.create({
      firmId: scope.firmId,
      clientCompanyId: parsed.clientCompanyId,
      serviceId: parsed.serviceId,
      serviceDomain: parsed.serviceDomain,
      taskName: parsed.taskName,
      cadence: parsed.cadence,
      slaHours: parsed.slaHours,
      nextRunAt: nextRun,
      status: 'active',
      createdBy: r.user.id,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'operations.schedule.created',
      resourceType: 'recurring_task',
      resourceId: String(schedule._id),
      metadata: {
        clientCompanyId: schedule.clientCompanyId,
        serviceDomain: schedule.serviceDomain,
        cadence: schedule.cadence,
      },
    });

    res.status(201).json({ ok: true, schedule });
  }),
);

phase3Router.post(
  '/operations/schedules/:scheduleId/run',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const result = await executeRecurringTask(scope.firmId, req.params.scheduleId, r.user.id);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'operations.schedule.executed',
      resourceType: 'recurring_task',
      resourceId: req.params.scheduleId,
      metadata: {
        createdServiceRequestId: result.createdServiceRequestId,
      },
    });

    res.status(200).json({ ok: true, ...result });
  }),
);

phase3Router.post(
  '/operations/run-due',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const result = await runDueRecurringTasksForFirm(scope.firmId, r.user.id);
    res.status(200).json({ ok: true, ...result });
  }),
);
const escalationCreateSchema = z.object({
  clientCompanyId: z.string().min(1),
  serviceRequestId: z.string().nullable().optional(),
  category: z.enum(['SLA_BREACH', 'CHURN_RISK', 'COMPLIANCE_ALERT', 'CLIENT_COMPLAINT', 'EXPERT_BLOCKER']),
  severity: z.enum(['medium', 'high', 'critical']).default('high'),
  title: z.string().min(3).max(200),
  description: z.string().min(5).max(2000),
  assignedTo: z.string().nullable().optional(),
});

const escalationResolveSchema = z.object({
  resolutionNotes: z.string().min(3).max(2000),
});

// Module 5: Renewal & Client Retention
phase3Router.get(
  '/retention/renewals',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const windowDays = typeof req.query.windowDays === 'string' ? Math.max(1, Number(req.query.windowDays) || 30) : 30;
    const scope = resolveTenantScope(r, queryClientId);
    if (!scope.isClientUser && scope.clientCompanyId) {
      await assertClientBelongsToFirm(scope.firmId, scope.clientCompanyId);
    }
    const retention = await getRetentionSummary(scope.firmId, scope.clientCompanyId, windowDays);
    res.status(200).json({ ok: true, retention });
  }),
);

phase3Router.post(
  '/retention/notify',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const bodyClientId =
      typeof req.body?.clientCompanyId === 'string' && req.body.clientCompanyId.length > 0
        ? req.body.clientCompanyId
        : null;
    const windowDays = typeof req.body?.windowDays === 'number' ? Math.max(1, req.body.windowDays) : 30;
    const scope = resolveTenantScope(r, bodyClientId);
    const result = await triggerRenewalNotifications(scope.firmId, scope.clientCompanyId, windowDays);

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'retention.notifications_sent',
      resourceType: 'retention',
      resourceId: scope.clientCompanyId ?? scope.firmId,
      metadata: {
        notificationsSent: result.notificationsSent,
        expiringSoonCount: result.retention.expiringSoonCount,
        pastDueCount: result.retention.pastDueCount,
      },
    });

    res.status(200).json({ ok: true, ...result });
  }),
);

// Module 6: Cross-Client Business Insights
phase3Router.get(
  '/insights/summary',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const insights = await generateBusinessInsights(scope.firmId);
    res.status(200).json({ ok: true, insights });
  }),
);

// Module 7: Escalation Management
phase3Router.get(
  '/escalations',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const queryClientId = typeof req.query.clientCompanyId === 'string' ? req.query.clientCompanyId : null;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : null;
    const scope = resolveTenantScope(r, queryClientId);

    const query: Record<string, unknown> = { firmId: scope.firmId };
    if (scope.clientCompanyId) query.clientCompanyId = scope.clientCompanyId;
    if (statusFilter && ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(statusFilter)) {
      query.status = statusFilter;
    }

    const escalations = await EscalationCaseModel.find(query).sort({ createdAt: -1 }).lean();
    res.status(200).json({ ok: true, escalations });
  }),
);

phase3Router.post(
  '/escalations',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const parsed = escalationCreateSchema.parse(req.body);
    const scope = resolveTenantScope(r, parsed.clientCompanyId);
    const targetClientId = scope.isClientUser ? scope.clientCompanyId! : parsed.clientCompanyId;

    if (!scope.isClientUser) {
      await assertClientBelongsToFirm(scope.firmId, targetClientId);
    }
    const escalation = await createEscalationCase({
      firmId: scope.firmId,
      clientCompanyId: targetClientId,
      serviceRequestId: parsed.serviceRequestId ?? null,
      category: parsed.category,
      severity: parsed.severity,
      title: parsed.title,
      description: parsed.description,
      assignedTo: parsed.assignedTo ?? null,
      createdBy: r.user.id,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'escalation.created',
      resourceType: 'escalation_case',
      resourceId: String(escalation._id),
      metadata: {
        clientCompanyId: escalation.clientCompanyId,
        category: escalation.category,
        severity: escalation.severity,
      },
    });

    res.status(201).json({ ok: true, escalation });
  }),
);

phase3Router.patch(
  '/escalations/:escalationId/resolve',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager'),
  asyncHandler(async (req: Request, res: Response) => {
    const r = req as AuthedRequest;
    const scope = resolveTenantScope(r, null);
    const parsed = escalationResolveSchema.parse(req.body);

    const escalation = await resolveEscalationCase({
      firmId: scope.firmId,
      escalationId: req.params.escalationId,
      resolvedBy: r.user.id,
      resolutionNotes: parsed.resolutionNotes,
    });

    await writeAudit({
      companyId: scope.firmId,
      actor: { userId: r.user.id, email: r.user.email, role: r.user.role },
      action: 'escalation.resolved',
      resourceType: 'escalation_case',
      resourceId: String(escalation._id),
      metadata: {
        resolutionNotes: parsed.resolutionNotes,
      },
    });

    res.status(200).json({ ok: true, escalation });
  }),
);