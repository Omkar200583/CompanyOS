// ai-engine/src/tools/duplicate-detection.tool.ts
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import {
  getInvoiceById,
  appendAudit,
  getPolicyRules,
  findDuplicateCandidates,
  setInvoiceStatus,
} from '../services/invoice.service.js';

export function createDuplicateDetectionTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);
        const rules = await getPolicyRules(ctx.companyId);

        const checksum = invoice.file?.checksum ?? null;
        if (!checksum && (!invoice.invoiceNumber || !invoice.vendorName)) {
          return {
            ok: true as const,
            data: {
              invoiceId: input.invoiceId,
              isDuplicate: false,
              duplicates: [],
              warnings: ['Invoice number, vendor, and file checksum are unavailable; duplicate check skipped'],
            },
          };
        }

        const warnings: string[] = [];
        if (!invoice.invoiceNumber || !invoice.vendorName) {
          warnings.push('Invoice number or vendor missing; checked file checksum duplicate only');
        }

        const duplicates = await findDuplicateCandidates(
          ctx.companyId,
          {
            invoiceId: input.invoiceId,
            checksum,
            invoiceNumber: invoice.invoiceNumber,
            vendorName: invoice.vendorName,
            createdAt: invoice.createdAt ?? null,
          },
          rules.duplicateWindowDays,
        );

        const isDuplicate = duplicates.length > 0;
        if (isDuplicate && invoice.status !== 'excluded') {
          await setInvoiceStatus(input.invoiceId, 'duplicate', ctx.companyId);
        }

        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'invoice.duplicate_check',
          resourceType: 'invoice',
          resourceId: input.invoiceId,
          executionId: ctx.executionId,
          metadata: { isDuplicate, duplicateIds: duplicates.map((d) => d.invoiceId) },
        });

        return {
          ok: true as const,
          data: {
            invoiceId: input.invoiceId,
            isDuplicate,
            duplicates,
            warnings,
          },
        };
      } catch (error) {
        return toolError('check_duplicate_invoice', error);
      }
    },
    {
      name: 'check_duplicate_invoice',
      description:
        'Detect whether an invoice is a duplicate of an earlier invoice in the current company: identical file checksum or same vendor + same invoice number within the policy duplicate window.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('Invoice document id'),
      }),
    },
  );
}
