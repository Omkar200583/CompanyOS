import { z } from 'zod';

/** Canonical agent registry — the CompanyOS specialized agents. */
export const AGENT_NAMES = [
  'manager',
  'document',
  'verification',
  'finance',
  'compliance',
  'approval',
  'reporting',
  'client_success', 'domain_specialist',
] as const;

export const agentNameSchema = z.enum(AGENT_NAMES);
export type AgentName = (typeof AGENT_NAMES)[number];

/** Plan the Manager Agent produces for a request. */
export const workflowPlanSchema = z.object({
  requestType: z.enum(['invoice_processing', 'monthly_report', 'single_agent', 'service_engagement', 'freeform']),
  steps: z.array(agentNameSchema),
  description: z.string(),
  reasoning: z.string().default(''),
});
export type WorkflowPlan = z.infer<typeof workflowPlanSchema>;

/** Approval request record used by the Approval Agent / human-approval node. */
export const approvalRequestSchema = z.object({
  approvalId: z.string(),
  invoiceId: z.string(),
  companyId: z.string(),
  amountPaise: z.number(),
  currency: z.string().nullable(),
  reason: z.string(),
  assignedRole: z.enum(['manager', 'admin']),
  requestedBy: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  createdAt: z.string(),
});
export type ApprovalRequestRecord = z.infer<typeof approvalRequestSchema>;

export const approvalDecisionSchema = z.object({
  approvalId: z.string(),
  decision: z.enum(['approved', 'rejected']),
  decidedBy: z.string(),
  comment: z.string().optional(),
});
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;

/** Result envelope every tool returns so agents can branch on it safely. */
export interface ToolResult<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

