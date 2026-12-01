import { z } from 'zod';

/**
 * Zod schemas for invoice extraction & verification.
 *
 * CRITICAL RULE: every field is nullable. Missing information on a document
 * MUST be null — the extraction pipeline must never hallucinate values.
 */

export const lineItemSchema = z.object({
  description: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  amount: z.number().nullable(),
});
export type LineItem = z.infer<typeof lineItemSchema>;

export const extractedInvoiceSchema = z.object({
  invoiceNumber: z.string().nullable(),
  vendorName: z.string().nullable(),
  vendorGstin: z.string().nullable(),
  invoiceDate: z.string().nullable(), // ISO yyyy-mm-dd
  dueDate: z.string().nullable(), // ISO yyyy-mm-dd
  subtotal: z.number().nullable(),
  taxableAmount: z.number().nullable(),
  cgst: z.number().nullable(),
  sgst: z.number().nullable(),
  igst: z.number().nullable(),
  totalTax: z.number().nullable(),
  grandTotal: z.number().nullable(),
  currency: z.string().nullable(),
  lineItems: z.array(lineItemSchema).default([]),
  extractionSource: z.enum(['pdf_text', 'ocr', 'manual']),
  extractionMethod: z.enum(['llm', 'rules']),
  warnings: z.array(z.string()).default([]),
});
export type ExtractedInvoice = z.infer<typeof extractedInvoiceSchema>;

export const verificationIssueSchema = z.object({
  field: z.string(),
  code: z.string(),
  message: z.string(),
  severity: z.enum(['error', 'warning']),
});
export type VerificationIssue = z.infer<typeof verificationIssueSchema>;

export const duplicateMatchSchema = z.object({
  invoiceId: z.string(),
  invoiceNumber: z.string().nullable(),
  vendorName: z.string().nullable(),
  grandTotal: z.number().nullable(),
  currency: z.string().nullable(),
  createdAt: z.string().nullable(),
});
export type DuplicateMatch = z.infer<typeof duplicateMatchSchema>;

export const verificationResultSchema = z.object({
  invoiceId: z.string(),
  ok: z.boolean(),
  status: z.enum(['valid', 'invalid', 'duplicate', 'needs_review']),
  checks: z.object({
    requiredFieldsPresent: z.boolean(),
    arithmeticConsistent: z.boolean(),
    gstinValid: z.boolean(),
    datesConsistent: z.boolean(),
    lineItemsSumConsistent: z.boolean(),
  }),
  issues: z.array(verificationIssueSchema),
  duplicates: z.array(duplicateMatchSchema),
  verifiedAt: z.string(),
});
export type VerificationResult = z.infer<typeof verificationResultSchema>;

export const complianceViolationSchema = z.object({
  code: z.string(),
  message: z.string(),
  severity: z.enum(['error', 'warning']),
});
export type ComplianceViolation = z.infer<typeof complianceViolationSchema>;

export const complianceResultSchema = z.object({
  invoiceId: z.string(),
  compliant: z.boolean(),
  requiresApproval: z.boolean(),
  violations: z.array(complianceViolationSchema),
  warnings: z.array(complianceViolationSchema),
  requiredActions: z.array(z.string()),
  policyId: z.string().nullable(),
  checkedAt: z.string(),
  disclaimer: z.string(),
});
export type ComplianceResult = z.infer<typeof complianceResultSchema>;

export const vendorSummarySchema = z.object({
  vendorName: z.string(),
  vendorGstin: z.string().nullable(),
  invoiceCount: z.number().int(),
  grandTotalPaise: z.number(),
  totalTaxPaise: z.number(),
});
export type VendorSummary = z.infer<typeof vendorSummarySchema>;

export const financeSummarySchema = z.object({
  invoiceIds: z.array(z.string()),
  excludedInvoiceIds: z.array(z.string()),
  invoiceCount: z.number().int(),
  currency: z.string().nullable(),
  totals: z.object({
    subtotalPaise: z.number(),
    taxableAmountPaise: z.number(),
    cgstPaise: z.number(),
    sgstPaise: z.number(),
    igstPaise: z.number(),
    totalTaxPaise: z.number(),
    grandTotalPaise: z.number(),
  }),
  vendorWise: z.array(vendorSummarySchema),
  monthly: z.array(
    z.object({
      month: z.string(), // yyyy-mm
      invoiceCount: z.number().int(),
      grandTotalPaise: z.number(),
    }),
  ),
  budget: z
    .object({
      monthlyBudgetPaise: z.number(),
      spentPaise: z.number(),
      remainingPaise: z.number(),
      withinBudget: z.boolean(),
    })
    .nullable(),
  computedAt: z.string(),
});
export type FinanceSummary = z.infer<typeof financeSummarySchema>;
