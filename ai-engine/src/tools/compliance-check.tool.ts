import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import {
  getInvoiceById,
  getOrCreateActivePolicy,
  appendAudit,
  updateInvoiceCompliance,
  normalizeVendorKey,
} from '../services/invoice.service.js';
import { rupeesToPaise, paiseToRupees, formatINR } from '../utils/money.js';
import { COMPLIANCE_DISCLAIMER } from '../prompts/compliance.prompt.js';
import type { ComplianceResult, ComplianceViolation } from '../schemas/invoice.schema.js';

/**
 * check_compliance_policy: screen one invoice against the company's
 * configured policy. Deterministic screening only — never legal/tax advice.
 */
export function createComplianceCheckTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);
        const policy = await getOrCreateActivePolicy(ctx.companyId);
        const rules = policy.rules;

        const violations: ComplianceViolation[] = [];
        const warnings: ComplianceViolation[] = [];
        const requiredActions: string[] = [];

        if (invoice.status === 'invalid') {
          violations.push({ code: 'VERIFICATION_FAILED', message: 'Invoice failed deterministic verification', severity: 'error' });
          requiredActions.push('Fix or reject the invoice before payment');
        }
        if (invoice.status === 'duplicate') {
          violations.push({ code: 'DUPLICATE_INVOICE', message: 'Invoice matches an earlier invoice (same vendor and number)', severity: 'error' });
          requiredActions.push('Human review required: confirm whether this is a duplicate submission');
        }

        const fieldValues: Record<string, unknown> = {
          invoiceNumber: invoice.invoiceNumber,
          vendorName: invoice.vendorName,
          invoiceDate: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          grandTotal: invoice.grandTotal,
        };
        for (const field of rules.requiredFields) {
          if (fieldValues[field] === null || fieldValues[field] === undefined || fieldValues[field] === '') {
            violations.push({ code: 'MISSING_REQUIRED_FIELD', message: `Policy requires field "${field}" but it is missing`, severity: 'error' });
          }
        }

        const vendorKey = normalizeVendorKey(invoice.vendorName);
        if (vendorKey && rules.blockedVendors.map((v) => normalizeVendorKey(v)).includes(vendorKey)) {
          violations.push({ code: 'BLOCKED_VENDOR', message: `Vendor "${invoice.vendorName}" is on the blocked list`, severity: 'error' });
          requiredActions.push('Do not process invoices from blocked vendors');
        }

        const grandTotalPaise = rupeesToPaise(invoice.grandTotal) ?? 0;
        const requiresApproval = grandTotalPaise > rules.approvalThresholdPaise;
        if (requiresApproval) {
          requiredActions.push(
            `Manager approval required: grand total ${formatINR(grandTotalPaise)} exceeds the ${formatINR(rules.approvalThresholdPaise)} policy threshold`,
          );
        }

        if (!invoice.vendorGstin) {
          warnings.push({ code: 'GSTIN_MISSING', message: 'Vendor GSTIN is missing', severity: 'warning' });
        }
        if (invoice.currency && rules.currency && invoice.currency.toUpperCase() !== rules.currency.toUpperCase()) {
          warnings.push({ code: 'CURRENCY_MISMATCH', message: `Invoice currency ${invoice.currency} differs from policy currency ${rules.currency}`, severity: 'warning' });
        }
        if (invoice.invoiceDate) {
          const ageDays = Math.floor((Date.now() - new Date(invoice.invoiceDate).getTime()) / 86_400_000);
          if (ageDays > rules.maxInvoiceAgeDays) {
            warnings.push({ code: 'STALE_INVOICE', message: `Invoice is ${ageDays} days old (policy max ${rules.maxInvoiceAgeDays})`, severity: 'warning' });
          }
        }

        const result: ComplianceResult = {
          invoiceId: input.invoiceId,
          compliant: violations.length === 0,
          requiresApproval,
          violations,
          warnings,
          requiredActions,
          policyId: String(policy._id),
          checkedAt: new Date().toISOString(),
          disclaimer: COMPLIANCE_DISCLAIMER,
        };

        await updateInvoiceCompliance(input.invoiceId, result);
        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'compliance.checked',
          resourceType: 'invoice',
          resourceId: input.invoiceId,
          executionId: ctx.executionId,
          metadata: {
            compliant: result.compliant,
            requiresApproval,
            violationCount: violations.length,
            grandTotalPaise,
            thresholdPaise: rules.approvalThresholdPaise,
            thresholdRupees: paiseToRupees(rules.approvalThresholdPaise),
          },
        });

        return { ok: true as const, data: result };
      } catch (error) {
        return toolError('check_compliance_policy', error);
      }
    },
    {
      name: 'check_compliance_policy',
      description:
        'Screen an invoice against the configured company policy: approval threshold, required fields, blocked vendors, duplicates, currency and staleness. Returns violations, warnings and required actions. Automated screening only — not legal or tax certification.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('Invoice document id'),
      }),
    },
  );
}
