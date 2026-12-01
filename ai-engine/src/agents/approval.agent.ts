import { interrupt } from '@langchain/langgraph';
import {
  appendAudit,
  setInvoiceStatus,
  updateApprovalDecision,
  listPendingApprovals,
  getInvoiceById,
} from '../services/invoice.service.js';
import { formatINR } from '../utils/money.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { HumanReviewInterrupt, HumanApprovalInterrupt, ReviewDecision } from '../state/graph.types.js';
import type { ApprovalDecision } from '../schemas/agent.schema.js';

export async function humanReviewNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  const flagged = Object.values(state.verificationResults).filter(
    (r) => r.status === 'duplicate' || r.status === 'invalid',
  );
  if (flagged.length === 0) return {};

  const flaggedInvoices = await Promise.all(
    flagged.map(async (r) => {
      const extracted = state.extractedInvoices[r.invoiceId];
      const stored = extracted ? null : await getInvoiceById(state.companyId, r.invoiceId).catch(() => null);
      return {
        invoiceId: r.invoiceId,
        status: r.status,
        reasons: r.issues.length ? r.issues.map((i) => i.message) : [`Flagged as ${r.status}`],
        invoiceNumber: extracted?.invoiceNumber ?? stored?.invoiceNumber ?? null,
        vendorName: extracted?.vendorName ?? stored?.vendorName ?? null,
        grandTotal: extracted?.grandTotal ?? stored?.grandTotal ?? null,
      };
    }),
  );

  const payload: HumanReviewInterrupt = {
    type: 'human_review',
    message:
      'Invoices were flagged during verification (duplicate/invalid). A human reviewer must decide whether to continue processing them or exclude them. Workflow paused.',
    flaggedInvoices,
  };

  const decision = interrupt(payload) as unknown as ReviewDecision;
  const flaggedIds = new Set(flagged.map((f) => f.invoiceId));
  const targetIds = decision.invoiceIds?.length
    ? decision.invoiceIds.filter((id) => flaggedIds.has(id))
    : flagged.map((f) => f.invoiceId);

  if (decision.action === 'exclude') {
    for (const invoiceId of targetIds) {
      await setInvoiceStatus(invoiceId, 'excluded', state.companyId);
    }
  }

  const normalizedDecision: ReviewDecision = {
    ...decision,
    invoiceIds: targetIds,
  };

  await appendAudit(state.companyId, {
    actorType: 'user',
    actorId: decision.reviewedBy,
    agent: 'approval',
    action: 'workflow.human_review_recorded',
    resourceType: 'workflow',
    resourceId: state.executionId,
    executionId: state.executionId,
    metadata: {
      action: decision.action,
      invoiceIds: targetIds,
      comment: decision.comment ?? null,
    },
  });

  return {
    reviewDecision: normalizedDecision,
    history: [
      {
        node: 'human_review',
        agent: 'approval',
        at: new Date().toISOString(),
        summary: `Human review by ${decision.reviewedBy}: ${decision.action} (${targetIds.length} of ${flagged.length} flagged)`,
        toolsUsed: [],
      },
    ],
  };
}

export async function humanApprovalNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  const pending = await listPendingApprovals(state.companyId, state.executionId);
  const pendingForExecution = pending.filter((a) => state.invoiceIds.includes(a.invoiceId));
  if (pendingForExecution.length === 0) return {};

  const payload: HumanApprovalInterrupt = {
    type: 'human_approval',
    message:
      'Invoices above the policy approval threshold require an authorized human manager. The workflow is paused - nothing is approved automatically and no payment is initiated.',
    approvals: pendingForExecution.map((a) => ({
      approvalId: a.approvalId,
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber,
      vendorName: a.vendorName,
      amountPaise: a.amountPaise,
      currency: a.currency,
      reason: a.reason,
      assignedRole: a.assignedRole,
    })),
  };

  const resumeValue = interrupt(payload) as unknown as { decisions?: ApprovalDecision[] };
  const decisions = Array.isArray(resumeValue?.decisions) ? resumeValue.decisions : [];

  const recorded: ApprovalDecision[] = [];
  for (const decision of decisions) {
    const approval = pendingForExecution.find((a) => a.approvalId === decision.approvalId);
    if (!approval) continue;
    await updateApprovalDecision(state.companyId, decision.approvalId, {
      status: decision.decision === 'approved' ? 'approved' : 'rejected',
      decidedBy: decision.decidedBy,
      comment: decision.comment ?? null,
    });
    await setInvoiceStatus(
      approval.invoiceId,
      decision.decision === 'approved' ? 'approved' : 'rejected',
      state.companyId,
    );
    await appendAudit(state.companyId, {
      actorType: 'user',
      actorId: decision.decidedBy,
      agent: 'approval',
      action: decision.decision === 'approved' ? 'approval.human_approved' : 'approval.human_rejected',
      resourceType: 'approval',
      resourceId: decision.approvalId,
      executionId: state.executionId,
      metadata: {
        invoiceId: approval.invoiceId,
        amount: formatINR(approval.amountPaise),
        comment: decision.comment ?? null,
        decidedByRole: 'manager',
      },
    });
    recorded.push(decision);
  }

  return {
    approvalDecisions: recorded,
    history: [
      {
        node: 'human_approval',
        agent: 'approval',
        at: new Date().toISOString(),
        summary: `Human approval recorded for ${recorded.length} of ${pendingForExecution.length} request(s)`,
        toolsUsed: [],
      },
    ],
  };
}
