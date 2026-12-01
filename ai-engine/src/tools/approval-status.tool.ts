import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { getApprovalById, getApprovalByInvoiceId, appendAudit } from '../services/invoice.service.js';

/**
 * get_approval_status: read the status of an approval request by id or by
 * invoice. Read-only; decisions are recorded exclusively by humans via the
 * approval endpoints / workflow resume.
 */
export function createApprovalStatusTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        if (!input.approvalId && !input.invoiceId) {
          return toolError('get_approval_status', 'Provide approvalId or invoiceId');
        }
        const approval = input.approvalId
          ? await getApprovalById(ctx.companyId, input.approvalId)
          : await getApprovalByInvoiceId(ctx.companyId, input.invoiceId!);
        if (!approval) {
          return { ok: true as const, data: { found: false, status: null } };
        }
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'approval.status_read',
          resourceType: 'approval',
          resourceId: approval.approvalId,
          executionId: ctx.executionId,
          metadata: { status: approval.status },
        });
        return {
          ok: true as const,
          data: {
            found: true,
            approvalId: approval.approvalId,
            invoiceId: approval.invoiceId,
            invoiceNumber: approval.invoiceNumber,
            vendorName: approval.vendorName,
            amountPaise: approval.amountPaise,
            currency: approval.currency,
            reason: approval.reason,
            assignedRole: approval.assignedRole,
            status: approval.status,
            decidedBy: approval.decidedBy,
            decisionComment: approval.decisionComment,
            decidedAt: approval.decidedAt?.toISOString() ?? null,
            createdAt: approval.createdAt?.toISOString() ?? null,
            workflowExecutionId: approval.workflowExecutionId,
          },
        };
      } catch (error) {
        return toolError('get_approval_status', error);
      }
    },
    {
      name: 'get_approval_status',
      description: 'Read the current status of an approval request (pending/approved/rejected/cancelled) by approval id or invoice id.',
      schema: z
        .object({
          approvalId: z.string().optional().describe('Approval request id'),
          invoiceId: z.string().optional().describe('Invoice id (latest approval for it)'),
        })
        .refine((v) => Boolean(v.approvalId || v.invoiceId), { message: 'Provide approvalId or invoiceId' }),
    },
  );
}
