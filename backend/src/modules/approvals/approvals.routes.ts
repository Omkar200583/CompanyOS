import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { listApprovalsQuerySchema, decisionSchema } from '../../validators/approval.validators.js';
import { ApprovalModel } from '../../models/approval.model.js';
import { AgentExecutionModel } from '../../models/agent-execution.model.js';
import { aiEngine } from '../../services/ai-engine.service.js';
import { syncExecution, applyExecutionSideEffects, assertCanDecideApproval } from '../../services/invoice.service.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { notifyUser } from '../../services/notification.service.js';
import { notifyApprovalDecision } from '../../services/email/email-hooks.js';
import { NotFoundError } from '../../utils/errors.js';

export const approvalsRouter = Router();

approvalsRouter.get('/approvals', requireAuth, requireCompany, validate(listApprovalsQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const filter: Record<string, unknown> = { companyId: user.companyId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.invoiceId) filter.invoiceId = req.query.invoiceId;
  const total = await ApprovalModel.countDocuments(filter);
  const approvals = await ApprovalModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Number(req.query.limit) || 50)
    .skip(Number(req.query.offset) || 0);
  res.json({ ok: true, total, count: approvals.length, approvals });
}));

approvalsRouter.get('/approvals/:id', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const approval = await ApprovalModel.findOne({ approvalId: req.params.id, companyId: user.companyId });
  if (!approval) throw new NotFoundError('Approval not found for this company');
  res.json({ ok: true, approval });
}));

async function decide(req: {
  approvalId: string;
  body: { comment?: string };
  user: AuthedRequest['user'];
  ip: string | null;
  decision: 'approved' | 'rejected';
}, res: import('express').Response): Promise<void> {
  const user = req.user;
  const approval = await ApprovalModel.findOne({ approvalId: req.approvalId, companyId: user.companyId });
  if (!approval) throw new NotFoundError('Approval not found for this company');
  assertCanDecideApproval(
    { id: String(user._id), role: user.role, companyId: user.companyId! },
    { companyId: approval.companyId, status: approval.status, requestedBy: approval.requestedBy },
  );

  // Resume the AI Engine workflow first so any engine/state rejection prevents partial local mutation.
  let execution = null;
  if (approval.workflowExecutionId) {
    const record = await AgentExecutionModel.findOne({
      executionId: approval.workflowExecutionId,
      companyId: user.companyId,
    });
    if (record && record.status === 'waiting_for_input') {
      execution = await aiEngine.resumeExecution(user.companyId!, approval.workflowExecutionId, {
        type: 'human_approval',
        decisions: [
          {
            approvalId: approval.approvalId,
            decision: req.decision,
            decidedBy: String(user._id),
            comment: req.body.comment,
          },
        ],
      });
    }
  }

  approval.status = req.decision;
  approval.decidedBy = String(user._id);
  approval.decisionComment = req.body.comment ?? null;
  approval.decidedAt = new Date();
  await approval.save();

  if (execution && approval.workflowExecutionId) {
    await applyExecutionSideEffects(user.companyId!, approval.workflowExecutionId, {
      status: execution.status,
      invoiceIds: execution.invoiceIds,
      interrupt: execution.interrupt ?? null,
      result: execution.result ?? null,
    });
    await AgentExecutionModel.updateOne(
      { executionId: approval.workflowExecutionId, companyId: user.companyId },
      {
        $set: {
          status: execution.status as never,
          interrupt: execution.interrupt ?? null,
          result: execution.result ?? null,
          error: execution.error ?? null,
          history: execution.history ?? [],
          lastSyncedAt: new Date(),
        },
      },
    );
  }

  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: req.decision === 'approved' ? 'approval.human_approved' : 'approval.human_rejected',
    resourceType: 'approval',
    resourceId: approval.approvalId,
    metadata: {
      invoiceId: approval.invoiceId,
      amountRupees: approval.amountRupees,
      comment: req.body.comment ?? null,
      workflowExecutionId: approval.workflowExecutionId,
    },
    ip: req.ip ?? null,
  });
  await notifyUser({
    companyId: user.companyId,
    userId: approval.requestedBy ?? String(user._id),
    message: `Approval ${approval.approvalId} was ${req.decision} by ${user.email}`,
    resourceType: 'approval',
    resourceId: approval.approvalId,
  });

  // Brevo decision email to the requester (fire-and-forget).
  try {
    const requester = approval.requestedBy
      ? await (await import('../../models/user.model.js')).UserModel.findById(approval.requestedBy).lean()
      : null;
    if (requester) {
      notifyApprovalDecision({
        to: requester.email,
        name: requester.name,
        title: approval.approvalId,
        decision: req.decision,
        reviewerName: user.name,
        reason: req.body.comment ?? undefined,
        firmId: user.companyId,
        userId: String(requester._id),
      });
    }
  } catch {
    // never fail the decision because of an email problem
  }

  res.json({ ok: true, approval, execution: execution ?? undefined });
}

approvalsRouter.post('/approvals/:id/approve', requireAuth, requireCompany, validate(decisionSchema), asyncHandler(async (req, res) => {
  await decide(
    { approvalId: req.params.id, body: req.body, user: (req as AuthedRequest).user, ip: req.ip ?? null, decision: 'approved' },
    res,
  );
}));

approvalsRouter.post('/approvals/:id/reject', requireAuth, requireCompany, validate(decisionSchema), asyncHandler(async (req, res) => {
  await decide(
    { approvalId: req.params.id, body: req.body, user: (req as AuthedRequest).user, ip: req.ip ?? null, decision: 'rejected' },
    res,
  );
}));

export async function refreshApprovalsFromExecution(companyId: string, executionId: string): Promise<void> {
  await syncExecution(companyId, executionId);
}
