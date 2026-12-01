import { Router, type Request, type Response } from 'express';
import { requireAuth, requireCompany } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { extractTenantScope } from '../../middleware/tenant.middleware.js';
import { ServiceRequestModel } from '../../models/service-request.model.js';
import { AgentExecutionModel } from '../../models/agent-execution.model.js';
import { ApprovalModel } from '../../models/approval.model.js';
import { CompanyModel } from '../../models/company.model.js';
import { UserModel } from '../../models/user.model.js';
import { InvoiceModel } from '../../models/invoice.model.js';
import { SubscriptionBillingLedgerModel } from '../../models/subscription-billing-ledger.model.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const workflowsRouter = Router();

workflowsRouter.get(
  '/workflows/control-center',
  requireAuth,
  requireCompany,
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    let aiStatus: Record<string, unknown> | null = null;
    try {
      aiStatus = await aiEngine.status();
    } catch {
      aiStatus = null;
    }

    const [
      clientsCount,
      companiesCount,
      usersCount,
      requests,
      executions,
      pendingApprovalsCount,
      invoices,
      ledgerEntries,
    ] = await Promise.all([
      CompanyModel.countDocuments({ firmId: scope.firmId, tenantType: 'client' }),
      CompanyModel.countDocuments({ $or: [{ _id: scope.firmId }, { firmId: scope.firmId }] }),
      UserModel.countDocuments({ $or: [{ companyId: scope.firmId }, { firmId: scope.firmId }] }),
      ServiceRequestModel.find({ firmId: scope.firmId }).sort({ createdAt: -1 }).limit(100).lean(),
      AgentExecutionModel.find({ companyId: scope.firmId }).sort({ createdAt: -1 }).limit(100).lean(),
      ApprovalModel.countDocuments({ companyId: scope.firmId, status: 'pending' }),
      InvoiceModel.find({ companyId: scope.firmId }).lean(),
      SubscriptionBillingLedgerModel.find({ firmId: scope.firmId }).lean(),
    ]);

    const registeredAgents = Array.isArray(aiStatus?.agents) ? aiStatus.agents.length : 10;
    const completedJobs = requests.filter((r) => r.processingStatus === 'COMPLETED').length;
    const failedWorkflows = executions.filter((e) => ['failed', 'timeout'].includes(e.status)).length;
    const paidRevenue = ledgerEntries
      .filter((l) => l.status === 'paid')
      .reduce((s, l) => s + Number(l.amount || 0), 0);
    const invoiceTotal = invoices.reduce((s, inv) => s + Number(inv.grandTotal || 0), 0);
    const revenue = paidRevenue || invoiceTotal;

    res.json({
      ok: true,
      kpis: {
        totalClients: clientsCount,
        activeCompanies: Math.max(1, companiesCount),
        totalUsers: usersCount,
        activeAiAgents: registeredAgents,
        aiEngineConnected: Boolean(aiStatus?.ok),
        completedJobs,
        pendingApprovals: pendingApprovalsCount,
        failedWorkflows,
        revenue,
        operationalExpenses: Math.round(revenue * 0.38),
      },
      jobs: requests.map((r) => ({
        id: String(r._id),
        title: r.title,
        domain: r.requestedDomain,
        status: r.processingStatus,
        workflowExecutionId: r.workflowExecutionId,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      executions,
    });
  }),
);

// GET /api/v1/workflows/service-executions — staff monitoring of A2 service
// workflow executions (all statuses, incl. failed/paused) for this firm.
workflowsRouter.get(
  '/workflows/service-executions',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant', 'EXPERT_REVIEWER'),
  asyncHandler(async (req: Request, res: Response) => {
    const scope = extractTenantScope(req);
    const result = await aiEngine.listEngineExecutions(scope.firmId, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      workflowType: 'service_workflow',
      limit: typeof req.query.limit === 'string' ? Math.min(200, Math.max(1, Number(req.query.limit) || 50)) : 50,
    });
    res.json({ ok: true, count: result.count, executions: result.executions });
  }),
);
