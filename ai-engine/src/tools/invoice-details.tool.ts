import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { getInvoiceById, appendAudit } from '../services/invoice.service.js';

/**
 * get_invoice_details: full record of one invoice (file bytes excluded).
 * Authorization: the invoice must belong to the caller's company.
 */
export function createInvoiceDetailsTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'invoice.details_read',
          resourceType: 'invoice',
          resourceId: input.invoiceId,
          executionId: ctx.executionId,
        });
        const doc = invoice.toObject();
        return {
          ok: true as const,
          data: {
            invoiceId: String(invoice._id),
            companyId: invoice.companyId,
            status: invoice.status,
            invoiceNumber: invoice.invoiceNumber,
            vendorName: invoice.vendorName,
            vendorGstin: invoice.vendorGstin,
            invoiceDate: invoice.invoiceDate,
            dueDate: invoice.dueDate,
            subtotal: invoice.subtotal,
            taxableAmount: invoice.taxableAmount,
            cgst: invoice.cgst,
            sgst: invoice.sgst,
            igst: invoice.igst,
            totalTax: invoice.totalTax,
            grandTotal: invoice.grandTotal,
            currency: invoice.currency,
            lineItems: invoice.lineItems,
            file: { fileName: doc.file?.fileName, mimeType: doc.file?.mimeType, sizeBytes: doc.file?.sizeBytes },
            extraction: invoice.extraction ?? null,
            verification: invoice.verification ?? null,
            compliance: invoice.compliance ?? null,
            createdAt: invoice.createdAt?.toISOString() ?? null,
          },
        };
      } catch (error) {
        return toolError('get_invoice_details', error);
      }
    },
    {
      name: 'get_invoice_details',
      description:
        'Fetch the complete stored record of a single invoice (extracted fields, verification, compliance, file metadata). Only invoices of the current company are accessible.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('The invoice document id'),
      }),
    },
  );
}
