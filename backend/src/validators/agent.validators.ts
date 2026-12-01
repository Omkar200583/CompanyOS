import { z } from 'zod';

export const executeAgentSchema = z.object({
  request: z.string().min(1).max(4000),
  agent: z.enum(['manager', 'document', 'verification', 'finance', 'compliance', 'approval', 'reporting']).optional(),
  invoiceIds: z.array(z.string()).max(50).optional(),
});

export const resumeExecutionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('human_review'),
    action: z.enum(['continue', 'exclude']),
    invoiceIds: z.array(z.string()).optional(),
    comment: z.string().max(2000).optional(),
  }),
  z.object({
    type: z.literal('human_approval'),
    decisions: z
      .array(
        z.object({
          approvalId: z.string().min(1),
          decision: z.enum(['approved', 'rejected']),
          comment: z.string().max(2000).optional(),
        }),
      )
      .min(1),
  }),
]);
