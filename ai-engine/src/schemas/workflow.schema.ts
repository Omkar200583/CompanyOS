import { z } from 'zod';
import { agentNameSchema } from './agent.schema.js';

export const serviceDomainSchema = z.enum([
  'ACCOUNTING',
  'TAX_GST',
  'LEGAL_DOCUMENTS',
  'PAYROLL',
  'INSURANCE',
  'RECRUITMENT',
  'COMPLIANCE',
  'CUSTOMER_SUPPORT',
  'CLIENT_SUCCESS',
  'INVOICE_PROCESSING',
]);

export const invoicePayloadSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/tiff', 'image/bmp']),
  contentBase64: z.string().min(1),
  sizeBytes: z.number().int().nonnegative().optional(),
});
export type InvoicePayload = z.infer<typeof invoicePayloadSchema>;

export const invoiceProcessingRequestSchema = z
  .object({
    companyId: z.string().min(1),
    userId: z.string().min(1),
    invoiceIds: z.array(z.string()).max(50).optional(),
    invoices: z.array(invoicePayloadSchema).max(50).optional(),
    policyId: z.string().optional(),
  })
  .refine((v) => (v.invoiceIds?.length ?? 0) + (v.invoices?.length ?? 0) > 0, {
    message: 'Provide invoiceIds or invoices payloads',
  });
export type InvoiceProcessingRequest = z.infer<typeof invoiceProcessingRequestSchema>;

export const monthlyReportRequestSchema = z.object({
  companyId: z.string().min(1),
  userId: z.string().min(1),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM')
    .optional(),
});
export type MonthlyReportRequest = z.infer<typeof monthlyReportRequestSchema>;

export const serviceDocumentRefSchema = z.object({
  documentId: z.string().min(1).max(128),
  originalName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(128),
  sizeBytes: z.number().int().nonnegative(),
  checksum: z.string().min(1).max(128),
  documentType: z.string().min(1).max(64),
});

export const serviceWorkflowRequestSchema = z.object({
  companyId: z.string().min(1),
  userId: z.string().min(1),
  serviceType: z.enum([
    'bookkeeping',
    'tax_preparation',
    'compliance',
    'insurance_claims',
    'recruitment',
    'customer_support',
    'financial_reporting',
    'invoice_processing',
  ]),
  serviceRequestId: z.string().optional(),
  clientCompanyId: z.string().optional(),
  input: z.record(z.unknown()).default({}),
  documents: z.array(serviceDocumentRefSchema).max(100).default([]),
  config: z.record(z.unknown()).default({}),
});
export type ServiceWorkflowRequest = z.infer<typeof serviceWorkflowRequestSchema>;

export const executeAgentRequestSchema = z.object({
  companyId: z.string().min(1),
  userId: z.string().min(1),
  request: z.string().min(1).max(4000),
  agent: agentNameSchema.optional(),
  invoiceIds: z.array(z.string()).max(50).optional(),
  serviceRequestId: z.string().optional(),
  clientCompanyId: z.string().optional(),
  serviceDomain: serviceDomainSchema.optional(),
  domainPayload: z.record(z.unknown()).optional(),
});
export type ExecuteAgentRequest = z.infer<typeof executeAgentRequestSchema>;

export const agentTestRequestSchema = z.object({
  agent: agentNameSchema,
  companyId: z.string().min(1).default('test-company'),
  userId: z.string().min(1).default('test-user'),
  invoiceIds: z.array(z.string()).max(50).default([]),
  input: z.record(z.unknown()).optional(),
});

export const resumeReviewSchema = z.object({
  type: z.literal('human_review'),
  action: z.enum(['continue', 'exclude']),
  invoiceIds: z.array(z.string()).optional(),
  reviewedBy: z.string().min(1),
  comment: z.string().max(2000).optional(),
});

export const resumeApprovalSchema = z.object({
  type: z.literal('human_approval'),
  decisions: z
    .array(
      z.object({
        approvalId: z.string().min(1),
        decision: z.enum(['approved', 'rejected']),
        decidedBy: z.string().min(1),
        comment: z.string().max(2000).optional(),
      }),
    )
    .min(1),
});

export const resumeServiceDecisionSchema = z.object({
  type: z.literal('service_decision'),
  action: z.enum(['approve', 'reject', 'provide', 'skip']),
  decidedBy: z.string().min(1),
  comment: z.string().max(2000).optional(),
  data: z.record(z.unknown()).optional(),
});

export const resumeRequestSchema = z.discriminatedUnion('type', [
  resumeReviewSchema,
  resumeApprovalSchema,
  resumeServiceDecisionSchema,
]);
export type ResumeRequest = z.infer<typeof resumeRequestSchema>;

export interface ExecutionResponseDTO {
  executionId: string;
  status: 'queued' | 'running' | 'waiting_for_input' | 'completed' | 'failed' | 'timeout';
  workflowType: string;
  companyId: string;
  createdAt?: string;
  updatedAt?: string;
  interrupt?: unknown;
  result?: unknown;
  error?: unknown;
}
