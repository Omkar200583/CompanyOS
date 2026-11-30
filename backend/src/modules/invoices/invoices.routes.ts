import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { uploadMiddleware, processUploads } from '../../middleware/upload.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { listInvoicesQuerySchema, updateInvoiceSchema, processInvoicesSchema } from '../../validators/invoice.validators.js';
import { InvoiceModel } from '../../models/invoice.model.js';
import { storageDelete } from './invoice.helpers.js';
import { writeAudit } from '../../models/audit-log.model.js';
import { NotFoundError } from '../../utils/errors.js';
import { startInvoiceProcessing } from '../../services/invoice.service.js';
import { notifyUser } from '../../services/notification.service.js';

export const invoicesRouter = Router();

/** POST /api/v1/invoices/upload — multipart upload of invoice PDFs/images. */
invoicesRouter.post(
  '/invoices/upload',
  requireAuth,
  requireCompany,
  requireRole('admin', 'manager', 'accountant'),
  (req, res, next) => uploadMiddleware(req, res, next),
  asyncHandler(async (req, res) => {
    const user = (req as AuthedRequest).user;
    const uploads = processUploads(req);
    const created = await InvoiceModel.insertMany(
      uploads.map((upload) => ({
        companyId: user.companyId,
        uploadedBy: String(user._id),
        createdBy: String(user._id),
        status: 'uploaded',
        file: {
          originalName: upload.originalName,
          storedName: upload.storedName,
          path: upload.path,
          mimeType: upload.mimeType,
          sizeBytes: upload.sizeBytes,
          checksum: upload.checksum,
        },
      })),
    );
    await writeAudit({
      companyId: user.companyId!,
      actor: { userId: String(user._id), email: user.email, role: user.role },
      action: 'invoice.uploaded',
      resourceType: 'invoice',
      metadata: { count: created.length, names: uploads.map((u) => u.originalName) },
      ip: req.ip ?? null,
    });
    res.status(201).json({
      ok: true,
      count: created.length,
      invoices: (created as unknown as Array<Record<string, unknown>>).map((inv) => serializeInvoice(inv as never)),
    });
  }),
);

/** GET /api/v1/invoices — tenant-scoped list with filters. */
invoicesRouter.get('/invoices', requireAuth, requireCompany, validate(listInvoicesQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const filter: Record<string, unknown> = { companyId: user.companyId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.vendorName) filter.vendorName = new RegExp(String(req.query.vendorName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const total = await InvoiceModel.countDocuments(filter);
  const invoices = await InvoiceModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(Number(req.query.limit) || 50)
    .skip(Number(req.query.offset) || 0);
  res.json({ ok: true, total, count: invoices.length, limit: req.query.limit, offset: req.query.offset, invoices: invoices.map((inv) => serializeInvoice(inv)) });
}));

/** GET /api/v1/invoices/:id */
invoicesRouter.get('/invoices/:id', requireAuth, requireCompany, asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const invoice = await InvoiceModel.findOne({ _id: req.params.id, companyId: user.companyId });
  if (!invoice) throw new NotFoundError('Invoice not found');
  res.json({ ok: true, invoice: serializeInvoice(invoice) });
}));

/** PATCH /api/v1/invoices/:id (admin/manager/accountant) */
invoicesRouter.patch('/invoices/:id', requireAuth, requireCompany, requireRole('admin', 'manager', 'accountant'), validate(updateInvoiceSchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const invoice = await InvoiceModel.findOne({ _id: req.params.id, companyId: user.companyId });
  if (!invoice) throw new NotFoundError('Invoice not found');
  const editable = ['invoiceNumber', 'vendorName', 'vendorGstin', 'invoiceDate', 'dueDate', 'grandTotal', 'currency'] as const;
  for (const field of editable) {
    if (req.body[field] !== undefined) {
      (invoice as unknown as Record<string, unknown>)[field] = req.body[field];
    }
  }
  if (req.body.status !== undefined && user.role === 'viewer') {
    throw new NotFoundError('Not allowed');
  }
  if (req.body.status !== undefined) invoice.status = req.body.status;
  await invoice.save();
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'invoice.updated',
    resourceType: 'invoice',
    resourceId: String(invoice._id),
    metadata: { ...req.body },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, invoice: serializeInvoice(invoice) });
}));

/** DELETE /api/v1/invoices/:id (admin/manager) — removes record + stored file. */
invoicesRouter.delete('/invoices/:id', requireAuth, requireCompany, requireRole('admin', 'manager'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const invoice = await InvoiceModel.findOne({ _id: req.params.id, companyId: user.companyId });
  if (!invoice) throw new NotFoundError('Invoice not found');
  if (invoice.status === 'approved') {
    res.status(409).json({ error: { code: 'CONFLICT', message: 'Approved invoices cannot be deleted' } });
    return;
  }
  await invoice.deleteOne();
  storageDelete(invoice.file.path);
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'invoice.deleted',
    resourceType: 'invoice',
    resourceId: String(invoice._id),
    ip: req.ip ?? null,
  });
  res.json({ ok: true, deleted: true });
}));

/** POST /api/v1/invoices/process — start the AI invoice-processing workflow (job-based). */
invoicesRouter.post('/invoices/process', requireAuth, requireCompany, requireRole('admin', 'manager', 'accountant'), validate(processInvoicesSchema), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const result = await startInvoiceProcessing(user.companyId!, String(user._id), req.body.invoiceIds);
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'workflow.invoice_processing_started',
    resourceType: 'agent-execution',
    resourceId: result.executionId,
    metadata: { invoiceIds: req.body.invoiceIds },
    ip: req.ip ?? null,
  });
  await notifyUser({
    companyId: user.companyId,
    userId: String(user._id),
    message: `Invoice processing started (${result.executionId})`,
    resourceType: 'agent-execution',
    resourceId: result.executionId,
  });
  res.status(202).json({ ok: true, ...result, statusUrl: `/api/v1/agents/executions/${result.executionId}` });
}));

export function serializeInvoice(invoice: {
  _id: unknown;
  companyId: string;
  status: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  vendorGstin: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  grandTotal: number | null;
  currency: string | null;
  file: { originalName: string; mimeType: string; sizeBytes: number; checksum: string };
  aiEngineInvoiceId: string | null;
  lastExecutionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: String(invoice._id),
    companyId: invoice.companyId,
    status: invoice.status,
    invoiceNumber: invoice.invoiceNumber,
    vendorName: invoice.vendorName,
    vendorGstin: invoice.vendorGstin,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    grandTotal: invoice.grandTotal,
    currency: invoice.currency,
    file: {
      originalName: invoice.file.originalName,
      mimeType: invoice.file.mimeType,
      sizeBytes: invoice.file.sizeBytes,
      checksum: invoice.file.checksum,
    },
    aiEngineInvoiceId: invoice.aiEngineInvoiceId,
    lastExecutionId: invoice.lastExecutionId,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
  };
}
