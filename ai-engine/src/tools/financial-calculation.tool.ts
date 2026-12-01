import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { getInvoicesByIds, getOrCreateActivePolicy, appendAudit, listCompanyInvoices } from '../services/invoice.service.js';
import { rupeesToPaise, sumPaise, paiseToRupees } from '../utils/money.js';
import type { FinanceSummary, VendorSummary } from '../schemas/invoice.schema.js';

/** Invoice statuses that count toward confirmed expenses. */
export const EXPENSE_STATUSES = ['valid', 'approved', 'pending_approval'] as const;
const EXCLUDED_STATUS_REASON: Record<string, string> = {
  invalid: 'failed verification',
  duplicate: 'flagged as duplicate',
  needs_review: 'awaiting human review',
  excluded: 'excluded by human reviewer',
  archived: 'archived',
  failed: 'processing failed',
  created: 'not yet processed',
  processing: 'processing in progress',
};

/**
 * calculate_financial_summary: decimal-safe aggregation (integer paise) of
 * totals, taxes, vendor-wise and monthly breakdowns, plus budget comparison.
 */
export function createFinancialCalculationTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const allInvoices = input.invoiceIds?.length
          ? await getInvoicesByIds(ctx.companyId, input.invoiceIds)
          : await listCompanyInvoices(ctx.companyId);

        const included = allInvoices.filter((inv) => (EXPENSE_STATUSES as readonly string[]).includes(inv.status));
        const excluded = allInvoices
          .filter((inv) => !(EXPENSE_STATUSES as readonly string[]).includes(inv.status))
          .map((inv) => ({ invoiceId: String(inv._id), status: inv.status, reason: EXCLUDED_STATUS_REASON[inv.status] ?? inv.status }));

        const totals = {
          subtotalPaise: sumPaise(...included.map((i) => rupeesToPaise(i.subtotal))),
          taxableAmountPaise: sumPaise(...included.map((i) => rupeesToPaise(i.taxableAmount))),
          cgstPaise: sumPaise(...included.map((i) => rupeesToPaise(i.cgst))),
          sgstPaise: sumPaise(...included.map((i) => rupeesToPaise(i.sgst))),
          igstPaise: sumPaise(...included.map((i) => rupeesToPaise(i.igst))),
          totalTaxPaise: sumPaise(...included.map((i) => rupeesToPaise(i.totalTax))),
          grandTotalPaise: sumPaise(...included.map((i) => rupeesToPaise(i.grandTotal))),
        };

        // Vendor-wise summary.
        const vendorMap = new Map<string, VendorSummary>();
        for (const inv of included) {
          const vendorName = inv.vendorName ?? '(unknown vendor)';
          const entry = vendorMap.get(vendorName) ?? {
            vendorName,
            vendorGstin: inv.vendorGstin,
            invoiceCount: 0,
            grandTotalPaise: 0,
            totalTaxPaise: 0,
          };
          entry.invoiceCount += 1;
          entry.grandTotalPaise = sumPaise(entry.grandTotalPaise, rupeesToPaise(inv.grandTotal));
          entry.totalTaxPaise = sumPaise(entry.totalTaxPaise, rupeesToPaise(inv.totalTax));
          if (!entry.vendorGstin && inv.vendorGstin) entry.vendorGstin = inv.vendorGstin;
          vendorMap.set(vendorName, entry);
        }
        const vendorWise = [...vendorMap.values()].sort((a, b) => b.grandTotalPaise - a.grandTotalPaise);

        // Monthly summary.
        const monthMap = new Map<string, { month: string; invoiceCount: number; grandTotalPaise: number }>();
        for (const inv of included) {
          if (!inv.invoiceDate) continue;
          const month = inv.invoiceDate.slice(0, 7);
          const entry = monthMap.get(month) ?? { month, invoiceCount: 0, grandTotalPaise: 0 };
          entry.invoiceCount += 1;
          entry.grandTotalPaise = sumPaise(entry.grandTotalPaise, rupeesToPaise(inv.grandTotal));
          monthMap.set(month, entry);
        }
        const monthly = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));

        // Budget comparison (per policy monthly budget, for the target month).
        let budget: FinanceSummary['budget'] = null;
        const policy = await getOrCreateActivePolicy(ctx.companyId);
        if (input.includeBudget && policy.rules.monthlyBudgetPaise !== null) {
          const targetMonth = input.month ?? new Date().toISOString().slice(0, 7);
          const spent = sumPaise(
            ...included
              .filter((inv) => (inv.invoiceDate ?? '').slice(0, 7) === targetMonth)
              .map((inv) => rupeesToPaise(inv.grandTotal)),
          );
          budget = {
            monthlyBudgetPaise: policy.rules.monthlyBudgetPaise,
            spentPaise: spent,
            remainingPaise: policy.rules.monthlyBudgetPaise - spent,
            withinBudget: spent <= policy.rules.monthlyBudgetPaise,
          };
        }

        const currency = included.find((inv) => inv.currency)?.currency ?? null;

        const summary: FinanceSummary = {
          invoiceIds: included.map((inv) => String(inv._id)),
          excludedInvoiceIds: excluded.map((e) => e.invoiceId),
          invoiceCount: included.length,
          currency,
          totals,
          vendorWise,
          monthly,
          budget,
          computedAt: new Date().toISOString(),
        };

        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'finance.summary_computed',
          resourceType: 'report',
          executionId: ctx.executionId,
          metadata: {
            invoiceCount: summary.invoiceCount,
            grandTotal: paiseToRupees(totals.grandTotalPaise),
            excludedCount: excluded.length,
          },
        });

        return { ok: true as const, data: { summary, excluded } };
      } catch (error) {
        return toolError('calculate_financial_summary', error);
      }
    },
    {
      name: 'calculate_financial_summary',
      description:
        'Compute a decimal-safe financial summary for the current company: total expenses, tax breakdown (CGST/SGST/IGST), vendor-wise and monthly aggregations, optional budget comparison. Invoices that failed verification, are duplicates or were excluded by reviewers are NOT counted; they are returned with reasons.',
      schema: z.object({
        invoiceIds: z.array(z.string()).optional().describe('Restrict to these invoice ids; default: all company invoices'),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('Month (yyyy-mm) for the budget comparison'),
        includeBudget: z.boolean().optional().default(false).describe('Compare spending with the configured monthly budget'),
      }),
    },
  );
}
