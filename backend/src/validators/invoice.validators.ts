import { z } from 'zod';

export const listInvoicesQuerySchema = z.object({
  status: z.string().optional(),
  vendorName: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const updateInvoiceSchema = z.object({
  invoiceNumber: z.string().max(80).optional(),
  vendorName: z.string().max(160).optional(),
  vendorGstin: z.string().max(20).optional(),
  invoiceDate: z.string().max(10).optional(),
  dueDate: z.string().max(10).optional(),
  grandTotal: z.number().min(0).nullable().optional(),
  status: z
    .enum([
      'uploaded',
      'processing',
      'extracted',
      'verified',
      'invalid',
      'duplicate',
      'pending_approval',
      'approved',
      'rejected',
      'excluded',
      'failed',
    ])
    .optional(),
});

export const processInvoicesSchema = z.object({
  invoiceIds: z.array(z.string()).min(1).max(50),
});
