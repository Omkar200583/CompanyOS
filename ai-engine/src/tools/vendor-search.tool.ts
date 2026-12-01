import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { searchVendors, appendAudit } from '../services/invoice.service.js';
import { paiseToRupees } from '../utils/money.js';

/**
 * search_vendor: search the company's vendor ledger by name or GSTIN.
 */
export function createVendorSearchTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const vendors = await searchVendors(ctx.companyId, input.query ?? null, input.limit ?? 20);
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'vendor.search',
          resourceType: 'vendor',
          executionId: ctx.executionId,
          metadata: { query: input.query ?? null, resultCount: vendors.length },
        });
        return {
          ok: true as const,
          data: {
            count: vendors.length,
            vendors: vendors.map((v) => ({
              vendorId: String(v._id),
              name: v.name,
              gstin: v.gstin,
              invoiceCount: v.invoiceCount,
              totalBilled: paiseToRupees(v.totalBilledPaise),
              firstSeenAt: v.firstSeenAt?.toISOString() ?? null,
              lastSeenAt: v.lastSeenAt?.toISOString() ?? null,
            })),
          },
        };
      } catch (error) {
        return toolError('search_vendor', error);
      }
    },
    {
      name: 'search_vendor',
      description: 'Search the vendor ledger of the current company by vendor name substring or GSTIN prefix. Returns vendor statistics (invoice count, total billed).',
      schema: z.object({
        query: z.string().optional().describe('Vendor name substring or GSTIN prefix; empty lists top vendors'),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
    },
  );
}
