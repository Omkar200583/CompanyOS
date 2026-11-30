import { z } from 'zod';

export const listApprovalsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  invoiceId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const decisionSchema = z
  .object({
    comment: z.string().max(2000).optional(),
    notes: z.string().max(2000).optional(),
  })
  .transform((val) => ({
    comment: val.comment ?? val.notes,
  }));
