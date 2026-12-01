import { describe, it, expect } from 'vitest';
import { Types } from 'mongoose';
import {
  invoiceProcessingRequestSchema,
  monthlyReportRequestSchema,
  executeAgentRequestSchema,
  resumeRequestSchema,
} from '../src/schemas/workflow.schema.js';
import { extractedInvoiceSchema } from '../src/schemas/invoice.schema.js';
import { workflowPlanSchema } from '../src/schemas/agent.schema.js';
import { createTools } from '../src/tools/index.js';
import { newCompany, uploadInvoices } from './helpers.js';

describe('Zod Schemas & Agent Tool Validation', () => {
  it('validates workflow request schemas and rejects invalid payloads', () => {
    expect(
      invoiceProcessingRequestSchema.safeParse({
        companyId: 'c1',
        userId: 'u1',
      }).success,
    ).toBe(false);

    expect(
      invoiceProcessingRequestSchema.safeParse({
        companyId: 'c1',
        userId: 'u1',
        invoices: [{ fileName: 'malware.exe', mimeType: 'application/x-msdownload', contentBase64: 'AAAA' }],
      }).success,
    ).toBe(false);

    expect(
      monthlyReportRequestSchema.safeParse({
        companyId: 'c1',
        userId: 'u1',
        month: '2026-13',
      }).success,
    ).toBe(false);

    expect(
      executeAgentRequestSchema.safeParse({
        companyId: 'c1',
        userId: 'u1',
        request: 'Run unknown agent',
        agent: 'payment_executor',
      }).success,
    ).toBe(false);

    expect(
      resumeRequestSchema.safeParse({
        type: 'human_review',
        action: 'exclude',
        reviewedBy: 'manager-1',
      }).success,
    ).toBe(true);

    expect(
      resumeRequestSchema.safeParse({
        type: 'human_approval',
        decisions: [],
      }).success,
    ).toBe(false);
  });

  it('enforces nullable fields on extractedInvoiceSchema and registered agent names on workflowPlanSchema', () => {
    const parsed = extractedInvoiceSchema.safeParse({
      invoiceNumber: null,
      vendorName: null,
      vendorGstin: null,
      invoiceDate: null,
      dueDate: null,
      subtotal: null,
      taxableAmount: null,
      cgst: null,
      sgst: null,
      igst: null,
      totalTax: null,
      grandTotal: null,
      currency: null,
      extractionSource: 'pdf_text',
      extractionMethod: 'rules',
    });
    expect(parsed.success).toBe(true);

    expect(
      workflowPlanSchema.safeParse({
        requestType: 'single_agent',
        steps: ['nonexistent_agent'],
        description: 'Invalid plan',
      }).success,
    ).toBe(false);
  });

  it('returns structured { ok: false, error } envelopes when tools receive missing or cross-tenant IDs', async () => {
    const companyA = newCompany();
    const companyB = newCompany();
    const [invA] = await uploadInvoices(companyA, [{ fileName: 'invoice-a.pdf' }]);
    const missingId = new Types.ObjectId().toString();

    const toolsB = createTools({ companyId: companyB, userId: 'user-b', executionId: 'exec-tools-1' });

    const detailsCrossTenant = await toolsB.getInvoiceDetails.invoke({ invoiceId: invA.invoiceId });
    expect(detailsCrossTenant.ok).toBe(false);

    const verifyMissing = await toolsB.verifyInvoice.invoke({ invoiceId: missingId });
    expect(verifyMissing.ok).toBe(false);

    const complianceMissing = await toolsB.checkCompliancePolicy.invoke({ invoiceId: missingId });
    expect(complianceMissing.ok).toBe(false);

    const auditRes = await toolsB.createAuditLog.invoke({
      action: 'tool.schema_test',
      resourceType: 'workflow',
      resourceId: 'exec-tools-1',
    });
    expect(auditRes.ok).toBe(true);
  });
});
