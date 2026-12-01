import { randomUUID } from 'node:crypto';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { getInvoicesByIds, listCompanyInvoices, appendAudit } from '../services/invoice.service.js';
import { COMPLIANCE_DISCLAIMER } from '../prompts/compliance.prompt.js';
import { paiseToRupees, rupeesToPaise, sumPaise } from '../utils/money.js';
import { ApprovalModel } from '../models/approval.model.js';
import type { FinanceSummary } from '../schemas/invoice.schema.js';
import { EXPENSE_STATUSES } from './financial-calculation.tool.js';

export type ReportType = 'invoice_summary' | 'monthly' | 'expenses' | 'compliance';

export interface StructuredReport {
  reportId: string;
  reportType: ReportType;
  companyId: string;
  month: string | null;
  generatedAt: string;
  generatedBy: string;
  invoiceCount: number;
  data: Record<string, unknown>;
  disclaimer: string;
}

export function createReportGenerationTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const month = input.month ?? null;
        const invoices = input.invoiceIds?.length
          ? await getInvoicesByIds(ctx.companyId, input.invoiceIds)
          : await listCompanyInvoices(ctx.companyId);

        let scoped = invoices;
        if (month) {
          scoped = scoped.filter((inv) => (inv.invoiceDate ?? '').slice(0, 7) === month);
        }

        if (input.reportType === 'monthly' || input.reportType === 'expenses') {
          scoped = scoped.filter((inv) =>
            (EXPENSE_STATUSES as readonly string[]).includes(inv.status),
          );
        }

        const money = (paise: number | null) => (paise === null ? null : paiseToRupees(paise));

        let data: Record<string, unknown>;
        if (input.reportType === 'invoice_summary') {
          data = {
            invoices: scoped.map((inv) => ({
              invoiceId: String(inv._id),
              invoiceNumber: inv.invoiceNumber,
              vendorName: inv.vendorName,
              invoiceDate: inv.invoiceDate,
              dueDate: inv.dueDate,
              grandTotal: money(rupeesToPaise(inv.grandTotal)),
              currency: inv.currency,
              status: inv.status,
            })),
          };
        } else if (input.reportType === 'monthly') {
          const byMonth = new Map<string, { month: string; invoiceCount: number; grandTotalPaise: number; taxPaise: number }>();
          for (const inv of scoped) {
            if (!inv.invoiceDate) continue;
            const m = inv.invoiceDate.slice(0, 7);
            const entry = byMonth.get(m) ?? { month: m, invoiceCount: 0, grandTotalPaise: 0, taxPaise: 0 };
            entry.invoiceCount += 1;
            entry.grandTotalPaise = sumPaise(entry.grandTotalPaise, rupeesToPaise(inv.grandTotal));
            entry.taxPaise = sumPaise(entry.taxPaise, rupeesToPaise(inv.totalTax));
            byMonth.set(m, entry);
          }
          data = {
            months: [...byMonth.values()]
              .sort((a, b) => a.month.localeCompare(b.month))
              .map((m) => ({
                month: m.month,
                invoiceCount: m.invoiceCount,
                grandTotal: paiseToRupees(m.grandTotalPaise),
                totalTax: paiseToRupees(m.taxPaise),
              })),
          };
        } else if (input.reportType === 'expenses') {
          const byVendor = new Map<string, { vendor: string; invoiceCount: number; grandTotalPaise: number }>();
          for (const inv of scoped) {
            const vendor = inv.vendorName ?? '(unknown vendor)';
            const entry = byVendor.get(vendor) ?? { vendor, invoiceCount: 0, grandTotalPaise: 0 };
            entry.invoiceCount += 1;
            entry.grandTotalPaise = sumPaise(entry.grandTotalPaise, rupeesToPaise(inv.grandTotal));
            byVendor.set(vendor, entry);
          }
          const totalPaise = sumPaise(...scoped.map((inv) => rupeesToPaise(inv.grandTotal)));
          data = {
            vendors: [...byVendor.values()]
              .sort((a, b) => b.grandTotalPaise - a.grandTotalPaise)
              .map((v) => ({
                vendor: v.vendor,
                invoiceCount: v.invoiceCount,
                grandTotal: paiseToRupees(v.grandTotalPaise),
              })),
            totalExpenses: paiseToRupees(totalPaise),
          };
        } else {
          const approvals = await ApprovalModel.find({ companyId: ctx.companyId }).sort({ createdAt: -1 }).limit(200);
          const scopedIds = new Set(scoped.map((inv) => String(inv._id)));
          data = {
            invoices: scoped.map((inv) => ({
              invoiceId: String(inv._id),
              invoiceNumber: inv.invoiceNumber,
              status: inv.status,
              compliant: inv.compliance ? inv.compliance.compliant : null,
              violations: inv.compliance?.violations ?? [],
              warnings: inv.compliance?.warnings ?? [],
              requiresApproval: inv.compliance ? inv.compliance.requiresApproval : null,
            })),
            approvals: approvals
              .filter((a) => scopedIds.has(a.invoiceId))
              .map((a) => ({
                approvalId: a.approvalId,
                invoiceId: a.invoiceId,
                amountPaise: a.amountPaise,
                amount: paiseToRupees(a.amountPaise),
                status: a.status,
                decidedBy: a.decidedBy,
                decidedAt: a.decidedAt?.toISOString() ?? null,
              })),
          };
        }

        const report: StructuredReport = {
          reportId: randomUUID(),
          reportType: input.reportType,
          companyId: ctx.companyId,
          month,
          generatedAt: new Date().toISOString(),
          generatedBy: ctx.userId,
          invoiceCount: scoped.length,
          data,
          disclaimer: COMPLIANCE_DISCLAIMER,
        };

        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'report.generated',
          resourceType: 'report',
          resourceId: report.reportId,
          executionId: ctx.executionId,
          metadata: { reportType: report.reportType, month, invoiceCount: report.invoiceCount },
        });

        return { ok: true as const, data: report };
      } catch (error) {
        return toolError('generate_financial_report', error);
      }
    },
    {
      name: 'generate_financial_report',
      description:
        'Generate a structured JSON report for the current company: invoice_summary (per-invoice), monthly (month-wise totals), expenses (vendor-wise expenses) or compliance (violations + approval decisions). Optionally restricted to a month and/or invoice ids.',
      schema: z.object({
        reportType: z.enum(['invoice_summary', 'monthly', 'expenses', 'compliance']),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('Restrict to month yyyy-mm'),
        invoiceIds: z.array(z.string()).optional().describe('Restrict to these invoice ids'),
      }),
    },
  );
}

export type { FinanceSummary };
