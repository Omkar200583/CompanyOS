import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import {
  getInvoiceById,
  createApprovalRecord,
  getApprovalByInvoiceId,
  appendAudit,
  setInvoiceStatus,
} from '../services/invoice.service.js';
import { rupeesToPaise, formatINR } from '../utils/money.js';

/**
 * create_approval_request: routes an invoice to an authorized human manager
 * for approval. INVARIANT: this NEVER approves an invoice and NEVER
 * initiates a payment — it only creates a pending request.
 */
export function createApprovalRequestTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);
        if (invoice.grandTotal === null) {
          return toolError('create_approval_request', 'Invoice grand total is unknown; extract and verify first');
        }

        // Idempotent: reuse an existing pending approval for this invoice.
        const existing = await getApprovalByInvoiceId(ctx.companyId, input.invoiceId);
        if (existing && existing.status === 'pending') {
          return {
            ok: true as const,
            data: {
              approvalId: existing.approvalId,
              invoiceId: input.invoiceId,
              amountPaise: existing.amountPaise,
              currency: existing.currency,
              reason: existing.reason,
              assignedRole: existing.assignedRole,
              requestedBy: existing.requestedBy,
              status: existing.status,
              createdAt: existing.createdAt?.toISOString() ?? null,
              reused: true,
            },
          };
        }

        const amountPaise = rupeesToPaise(invoice.grandTotal)!;
        const approval = await createApprovalRecord({
          companyId: ctx.companyId,
          invoiceId: input.invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          vendorName: invoice.vendorName,
          amountPaise,
          currency: invoice.currency,
          reason: input.reason ?? `Invoice ${invoice.invoiceNumber ?? input.invoiceId} requires manager approval`,
          assignedRole: 'manager',
          requestedBy: ctx.userId,
          workflowExecutionId: ctx.executionId,
        });

        await setInvoiceStatus(input.invoiceId, 'pending_approval');
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'approval.request_created',
          resourceType: 'approval',
          resourceId: approval.approvalId,
          executionId: ctx.executionId,
          metadata: {
            invoiceId: input.invoiceId,
            amount: formatINR(amountPaise),
            assignedRole: approval.assignedRole,
            note: 'Human decision required; no automatic approval possible',
          },
        });

        return {
          ok: true as const,
          data: {
            approvalId: approval.approvalId,
            invoiceId: input.invoiceId,
            amountPaise,
            currency: approval.currency,
            reason: approval.reason,
            assignedRole: approval.assignedRole,
            requestedBy: approval.requestedBy,
            status: approval.status,
            createdAt: approval.createdAt?.toISOString() ?? null,
            reused: false,
          },
        };
      } catch (error) {
        return toolError('create_approval_request', error);
      }
    },
    {
      name: 'create_approval_request',
      description:
        'Create a pending human approval request that routes an invoice to an authorized manager. This NEVER approves the invoice and NEVER initiates payment — a human must decide later.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('Invoice document id'),
        reason: z.string().max(500).optional().describe('Why approval is being requested'),
      }),
    },
  );
}
