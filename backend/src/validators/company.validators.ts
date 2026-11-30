import { z } from 'zod';

export const createCompanySchema = z.object({
  name: z.string().min(2).max(160),
  gstin: z.string().max(20).optional().nullable(),
  address: z.string().max(400).optional().nullable(),
  currency: z.string().length(3).default('INR'),
  settings: z
    .object({
      approvalThresholdRupees: z.number().min(0),
      monthlyBudgetRupees: z.number().min(0).nullable().optional(),
    })
    .optional(),
});

export const updateCompanySchema = createCompanySchema.partial();

export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
