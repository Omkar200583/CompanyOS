import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { executeAgentSchema, resumeExecutionSchema } from '../../validators/agent.validators.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { AgentExecutionModel } from '../../models/agent-execution.model.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { syncExecution, startInvoiceProcessing } from '../../services/invoice.service.js';
import { NotFoundError } from '../../utils/errors.js';

export const agentsRouter = Router();

/** POST /api/v1/agents/execute — free-form agent task via the AI Engine. */
agentsRouter.post('/agents/execute', requireAuth, requireCompany, validate(executeAgentSchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const execution = await aiEngine.executeAgent(user.companyId!, String(user._id), {
    request: req.body.request,
    agent: req.body.agent,
    invoiceIds: req.body.invoiceIds,
  });
  await AgentExecutionModel.updateOne(
    { executionId: execution.executionId, companyId: user.companyId },
    {
      $set: {
        status: execution.status as never,
        workflowType: execution.workflowType,
        result: execution.result ?? null,
        interrupt: execution.interrupt ?? null,
        error: execution.error ?? null,
        lastSyncedAt: new Date(),
      },
    },
    { upsert: true },
  );
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'agent.executed',
    resourceType: 'agent-execution',
    resourceId: execution.executionId,
    metadata: { agent: req.body.agent ?? 'manager (auto)', request: req.body.request.slice(0, 200) },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, execution });
}));

/** GET /api/v1/agents/status — proxied AI Engine agent/tool registry. */
agentsRouter.get('/agents/status', requireAuth, requireCompany, asyncHandler(async (_req, res) => {
  res.json({ ok: true, ...(await aiEngine.status()) });
}));

/** GET /api/v1/agents/executions — local execution records. */
agentsRouter.get('/agents/executions', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const filter: Record<string, unknown> = { companyId: user.companyId };
  if (req.query.status) filter.status = req.query.status;
  const executions = await AgentExecutionModel.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json({ ok: true, count: executions.length, executions });
}));

/** GET /api/v1/agents/executions/:id — sync from the AI Engine then return. */
agentsRouter.get('/agents/executions/:id', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const record = await syncExecution(user.companyId!, req.params.id);
  res.json({ ok: true, execution: record });
}));

/**
 * POST /api/v1/agents/executions/:id/retry — retry a failed execution.
 * Only invoice-processing executions can be retried (they carry the invoice
 * list needed to re-run). The original record keeps its failure state and its
 * retryCount is incremented; a new execution is started fresh.
 */
agentsRouter.post('/agents/executions/:id/retry', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const record = await AgentExecutionModel.findOne({ executionId: req.params.id, companyId: user.companyId });
  if (!record) throw new NotFoundError('Execution not found for this company');
  if (record.status !== 'failed' && record.status !== 'timeout') {
    res.status(409).json({ error: { code: 'WORKFLOW_STATE', message: `Only failed or timed-out executions can be retried (current: ${record.status})` } });
    return;
  }
  if (!record.invoiceIds?.length) {
    res.status(409).json({ error: { code: 'WORKFLOW_STATE', message: 'This execution has no invoice list to retry' } });
    return;
  }
  await AgentExecutionModel.updateOne({ _id: record._id }, { $inc: { retryCount: 1 } });
  const started = await startInvoiceProcessing(user.companyId!, String(user._id), record.invoiceIds);
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'agent.execution_retried',
    resourceType: 'agent-execution',
    resourceId: req.params.id,
    metadata: { newExecutionId: started.executionId, retryNumber: record.retryCount + 1 },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, retriedFrom: record.executionId, retryCount: record.retryCount + 1, ...started });
}));

/**
 * POST /api/v1/agents/executions/:id/resume — resume a paused workflow.
 * Used for human REVIEW decisions (duplicate/invalid invoices). Approval
 * decisions must go through /api/v1/approvals/:id/approve|reject so the
 * approval ledger is updated consistently.
 */
agentsRouter.post('/agents/executions/:id/resume', requireAuth, requireCompany, validate(resumeExecutionSchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const record = await AgentExecutionModel.findOne({ executionId: req.params.id, companyId: user.companyId });
  if (!record) throw new NotFoundError('Execution not found for this company');
  if (req.body.type !== 'human_review') {
    res.status(409).json({
      error: { code: 'WORKFLOW_STATE', message: 'Approval decisions must use POST /api/v1/approvals/:id/approve or /reject' },
    });
    return;
  }
  const execution = await aiEngine.resumeExecution(user.companyId!, req.params.id, {
    type: 'human_review',
    action: req.body.action,
    invoiceIds: req.body.invoiceIds,
    reviewedBy: String(user._id),
    comment: req.body.comment,
  });
  // Sync the post-resume state (and any new approval interrupts) so approval
  // mirrors, invoice statuses and the local execution record stay current.
  const synced = await syncExecution(user.companyId!, req.params.id);
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'workflow.human_review_submitted',
    resourceType: 'agent-execution',
    resourceId: req.params.id,
    metadata: { action: req.body.action, invoiceIds: req.body.invoiceIds ?? null },
    ip: req.ip ?? null,
  });
  res.json({
    ok: true,
    execution: {
      ...execution,
      status: synced.status,
      interrupt: synced.interrupt,
      result: synced.result,
      history: synced.history,
    },
  });
}));
