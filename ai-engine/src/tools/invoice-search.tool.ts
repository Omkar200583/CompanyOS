import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { searchInvoices } from '../services/invoice.service.js';
import { appendAudit } from '../services/invoice.service.js';

/**
 * search_invoices: query invoices belonging to the caller's company only.
 */
export function createSearchInvoicesTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const results = await searchInvoices(ctx.companyId, {
          vendorName: input.vendorName ?? null,
          invoiceNumber: input.invoiceNumber ?? null,
          dateFrom: input.dateFrom ?? null,
          dateTo: input.dateTo ?? null,
          status: input.status ?? null,
          minTotalPaise: input.minTotalPaise ?? null,
          maxTotalPaise: input.maxTotalPaise ?? null,
          limit: input.limit ?? 20,
        });
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'invoice.search',
          resourceType: 'invoice',
          executionId: ctx.executionId,
          metadata: { criteria: { ...input }, resultCount: results.length },
        });
        return {
          ok: true as const,
          data: {
            count: results.length,
            invoices: results.map((inv) => ({
              invoiceId: String(inv._id),
              invoiceNumber: inv.invoiceNumber,
              vendorName: inv.vendorName,
              invoiceDate: inv.invoiceDate,
              grandTotal: inv.grandTotal,
              currency: inv.currency,
              status: inv.status,
            })),
          },
        };
      } catch (error) {
        return toolError('search_invoices', error);
      }
    },
    {
      name: 'search_invoices',
      description:
        'Search invoices for the CURRENT company only (tenant isolation enforced). Filter by vendor name, invoice number, date range, status or total amount range. Returns compact invoice summaries.',
      schema: z.object({
        vendorName: z.string().optional().describe('Case-insensitive vendor name substring'),
        invoiceNumber: z.string().optional(),
        dateFrom: z.string().optional().describe('ISO yyyy-mm-dd lower bound on invoice date'),
        dateTo: z.string().optional().describe('ISO yyyy-mm-dd upper bound on invoice date'),
        status: z.string().optional().describe('Invoice status filter, e.g. valid, approved, pending_approval'),
        minTotalPaise: z.number().int().optional().describe('Minimum grand total in paise (100 paise = ₹1)'),
        maxTotalPaise: z.number().int().optional().describe('Maximum grand total in paise'),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
    },
  );
}
