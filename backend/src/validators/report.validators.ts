import { z } from 'zod';

export const createPolicySchema = z.object({
  name: z.string().min(2).max(120),
  rules: z.object({
    approvalThresholdRupees: z.number().min(0),
    monthlyBudgetRupees: z.number().min(0).nullable().optional(),
    requiredFields: z.array(z.string()).optional(),
    duplicateWindowDays: z.number().int().min(1).max(3650).optional(),
    maxInvoiceAgeDays: z.number().int().min(1).max(3650).optional(),
    blockedVendors: z.array(z.string()).optional(),
    currency: z.string().length(3).optional(),
  }),
});

export const updatePolicySchema = createPolicySchema.partial().extend({
  active: z.boolean().optional(),
});

export const reportQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM')
    .optional(),
});

export const exportQuerySchema = reportQuerySchema.extend({
  type: z.enum(['monthly', 'expenses', 'compliance']).default('expenses'),
  format: z.enum(['json', 'csv']).default('csv'),
});
