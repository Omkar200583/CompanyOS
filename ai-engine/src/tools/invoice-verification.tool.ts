// ai-engine/src/tools/invoice-verification.tool.ts
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import {
  getInvoiceById,
  appendAudit,
  updateInvoiceVerification,
  getPolicyRules,
} from '../services/invoice.service.js';
import { parseDateToIso } from '../services/extraction.service.js';
import { rupeesToPaise, sumPaise, paiseEquals, formatINR } from '../utils/money.js';
import type { VerificationResult, VerificationIssue } from '../schemas/invoice.schema.js';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function createInvoiceVerificationTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);
        if (!invoice.extraction) {
          return toolError('verify_invoice', 'Invoice has not been extracted yet; run extract_invoice_data first');
        }
        const rules = await getPolicyRules(ctx.companyId);
        const issues: VerificationIssue[] = [];

        const fieldValues: Record<string, unknown> = {
          invoiceNumber: invoice.invoiceNumber,
          vendorName: invoice.vendorName,
          invoiceDate: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          grandTotal: invoice.grandTotal,
          subtotal: invoice.subtotal,
          totalTax: invoice.totalTax,
          currency: invoice.currency,
        };
        for (const field of rules.requiredFields) {
          if (fieldValues[field] === null || fieldValues[field] === undefined || fieldValues[field] === '') {
            issues.push({ field, code: 'MISSING_FIELD', message: `Required field "${field}" is missing`, severity: 'error' });
          }
        }

        const grandTotalPaise = rupeesToPaise(invoice.grandTotal);
        const subtotalPaise = rupeesToPaise(invoice.subtotal);
        const totalTaxPaise = rupeesToPaise(invoice.totalTax);
        let arithmeticConsistent = true;

        if (grandTotalPaise !== null && subtotalPaise !== null && totalTaxPaise !== null) {
          const expected = sumPaise(subtotalPaise, totalTaxPaise);
          if (!paiseEquals(expected, grandTotalPaise)) {
            arithmeticConsistent = false;
            issues.push({
              field: 'grandTotal',
              code: 'ARITHMETIC_MISMATCH',
              message: `Subtotal + total tax (${formatINR(expected)}) != grand total (${formatINR(grandTotalPaise)})`,
              severity: 'error',
            });
          }
        }

        const cgstPaise = rupeesToPaise(invoice.cgst);
        const sgstPaise = rupeesToPaise(invoice.sgst);
        const igstPaise = rupeesToPaise(invoice.igst);
        if (totalTaxPaise !== null && [cgstPaise, sgstPaise, igstPaise].some((v) => v !== null)) {
          const declared = sumPaise(cgstPaise, sgstPaise, igstPaise);
          if (!paiseEquals(declared, totalTaxPaise)) {
            arithmeticConsistent = false;
            issues.push({
              field: 'totalTax',
              code: 'TAX_SPLIT_MISMATCH',
              message: `CGST+SGST+IGST (${formatINR(declared)}) != declared total tax (${formatINR(totalTaxPaise)})`,
              severity: 'error',
            });
          }
        }

        let lineItemsSumConsistent = true;
        if (invoice.lineItems.length > 0 && subtotalPaise !== null) {
          const itemsSum = sumPaise(...invoice.lineItems.map((li) => rupeesToPaise(li.amount)));
          const diff = Math.abs(itemsSum - subtotalPaise);
          if (diff > 100) {
            lineItemsSumConsistent = false;
            issues.push({
              field: 'lineItems',
              code: 'LINE_ITEMS_MISMATCH',
              message: `Line items sum (${formatINR(itemsSum)}) differs from subtotal (${formatINR(subtotalPaise)})`,
              severity: 'error',
            });
          } else if (diff > 0) {
            issues.push({
              field: 'lineItems',
              code: 'LINE_ITEMS_ROUNDING',
              message: `Line items sum differs from subtotal by ${(diff / 100).toFixed(2)} (rounding)`,
              severity: 'warning',
            });
          }
        }

        let gstinValid = true;
        if (invoice.vendorGstin) {
          gstinValid = GSTIN_REGEX.test(invoice.vendorGstin.toUpperCase());
          if (!gstinValid) {
            issues.push({
              field: 'vendorGstin',
              code: 'GSTIN_FORMAT_INVALID',
              message: `GSTIN "${invoice.vendorGstin}" does not match the 15-character Indian GSTIN format`,
              severity: 'warning',
            });
          }
        }

        let datesConsistent = true;
        const parsedInvDate = invoice.invoiceDate ? parseDateToIso(invoice.invoiceDate) : null;
        const parsedDueDate = invoice.dueDate ? parseDateToIso(invoice.dueDate) : null;

        if (invoice.invoiceDate && !parsedInvDate) {
          datesConsistent = false;
          issues.push({ field: 'invoiceDate', code: 'DATE_UNPARSEABLE', message: `Invoice date "${invoice.invoiceDate}" is invalid`, severity: 'error' });
        }
        if (invoice.dueDate && !parsedDueDate) {
          datesConsistent = false;
          issues.push({ field: 'dueDate', code: 'DATE_UNPARSEABLE', message: `Due date "${invoice.dueDate}" is invalid`, severity: 'warning' });
        }
        if (parsedInvDate && parsedDueDate && parsedDueDate < parsedInvDate) {
          datesConsistent = false;
          issues.push({ field: 'dueDate', code: 'DUE_BEFORE_INVOICE_DATE', message: 'Due date is before the invoice date', severity: 'error' });
        }
        if (parsedInvDate) {
          const days = (Date.now() - new Date(`${parsedInvDate}T00:00:00Z`).getTime()) / 86_400_000;
          if (Number.isFinite(days) && days > rules.maxInvoiceAgeDays) {
            issues.push({
              field: 'invoiceDate',
              code: 'INVOICE_TOO_OLD',
              message: `Invoice is ${Math.floor(days)} days old (policy max ${rules.maxInvoiceAgeDays})`,
              severity: 'warning',
            });
          }
        }

        const hasErrors = issues.some((i) => i.severity === 'error');
        const result: VerificationResult = {
          invoiceId: input.invoiceId,
          ok: !hasErrors,
          status: hasErrors ? 'invalid' : 'valid',
          checks: {
            requiredFieldsPresent: !issues.some((i) => i.code === 'MISSING_FIELD'),
            arithmeticConsistent,
            gstinValid,
            datesConsistent,
            lineItemsSumConsistent,
          },
          issues,
          duplicates: [],
          verifiedAt: new Date().toISOString(),
        };

        await updateInvoiceVerification(input.invoiceId, result, ctx.companyId);
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'invoice.verified',
          resourceType: 'invoice',
          resourceId: input.invoiceId,
          executionId: ctx.executionId,
          metadata: { ok: result.ok, status: result.status, issueCount: issues.length },
        });
        return { ok: true as const, data: result };
      } catch (error) {
        return toolError('verify_invoice', error);
      }
    },
    {
      name: 'verify_invoice',
      description:
        'Deterministically verify a stored invoice: required fields present, arithmetic consistent (subtotal + tax = grand total, tax split adds up, line items sum), GSTIN format valid, dates sane. Uses exact integer math and database checks only.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('Invoice document id'),
      }),
    },
  );
}
