import { readFile } from './storage.service.js';
import { aiEngine } from './ai-engine.service.js';
import { InvoiceModel, type IInvoice } from '../models/invoice.model.js';
import { AgentExecutionModel, type IAgentExecution } from '../models/agent-execution.model.js';
import { ApprovalModel } from '../models/approval.model.js';
import { VendorModel } from '../models/vendor.model.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';

interface InvoicePayload {
  fileName: string;
  mimeType: string;
  contentBase64: string;
  sizeBytes?: number;
}

function toEnginePayload(invoice: IInvoice): InvoicePayload {
  const buffer = readFile(invoice.file.path);
  return {
    fileName: invoice.file.originalName,
    mimeType: invoice.file.mimeType,
    contentBase64: buffer.toString('base64'),
    sizeBytes: invoice.file.sizeBytes,
  };
}

export async function ensureEngineInvoiceIds(
  companyId: string,
  userId: string,
  invoiceIds: string[],
): Promise<{ engineInvoiceIds: string[]; invoiceDocs: IInvoice[] }> {
  const invoiceDocs = await InvoiceModel.find({ _id: { $in: invoiceIds }, companyId });
  if (invoiceDocs.length !== invoiceIds.length) {
    throw new NotFoundError('One or more invoices do not exist for this company');
  }
  const engineInvoiceIds: string[] = [];
  const toCreate: { invoice: IInvoice; payload: InvoicePayload }[] = [];
  for (const doc of invoiceDocs) {
    if (doc.aiEngineInvoiceId) {
      engineInvoiceIds.push(doc.aiEngineInvoiceId);
    } else {
      toCreate.push({ invoice: doc, payload: toEnginePayload(doc) });
    }
  }
  if (toCreate.length) {
    const created = await aiEngine.createInvoices(
      companyId,
      userId,
      toCreate.map((t) => t.payload),
      toCreate.map((t) => String(t.invoice._id)),
    );
    for (let i = 0; i < toCreate.length; i += 1) {
      toCreate[i].invoice.aiEngineInvoiceId = created[i].invoiceId;
      await toCreate[i].invoice.save();
      engineInvoiceIds.push(created[i].invoiceId);
    }
  }
  return { engineInvoiceIds, invoiceDocs };
}

export async function startInvoiceProcessing(
  companyId: string,
  userId: string,
  invoiceIds: string[],
): Promise<{ executionId: string; status: string }> {
  const inFlight = await InvoiceModel.countDocuments({ _id: { $in: invoiceIds }, companyId, status: 'processing' });
  if (inFlight > 0) {
    throw new ConflictError(`${inFlight} invoice(s) are already being processed by an active workflow`);
  }
  const { engineInvoiceIds } = await ensureEngineInvoiceIds(companyId, userId, invoiceIds);
  await InvoiceModel.updateMany({ _id: { $in: invoiceIds }, companyId }, { $set: { status: 'processing' } });
  const execution = await aiEngine.submitInvoiceProcessing(companyId, userId, engineInvoiceIds);
  await AgentExecutionModel.create({
    executionId: execution.executionId,
    companyId,
    submittedBy: userId,
    workflowType: execution.workflowType ?? 'invoice_processing',
    status: execution.status ?? 'queued',
    invoiceIds,
    interrupt: null,
    result: null,
    error: null,
    history: [],
    startedAt: new Date(),
    lastSyncedAt: new Date(),
  });
  await InvoiceModel.updateMany(
    { _id: { $in: invoiceIds }, companyId },
    { $set: { lastExecutionId: execution.executionId, aiEngineStatus: execution.status } },
  );
  return { executionId: execution.executionId, status: execution.status };
}

export async function syncExecution(companyId: string, executionId: string): Promise<IAgentExecution> {
  const record = await AgentExecutionModel.findOne({ executionId, companyId });
  if (!record) throw new NotFoundError(`Execution ${executionId} not found for this company`);

  const wasAlreadyCompleted = record.status === 'completed';
  const engineExecution = await aiEngine.getExecution(companyId, executionId);
  record.status = (engineExecution.status as IAgentExecution['status']) ?? record.status;
  record.interrupt = engineExecution.interrupt ?? null;
  record.result = engineExecution.result ?? null;
  record.error = engineExecution.error ?? null;
  record.history = engineExecution.history ?? [];
  // Execution tracking: failure reason + completion timestamp/duration.
  if (!record.startedAt) record.startedAt = record.createdAt;
  if ((record.status === 'failed' || record.status === 'timeout') && engineExecution.error) {
    record.failureReason = String(
      (engineExecution.error as Record<string, unknown>).message
        ?? JSON.stringify(engineExecution.error).slice(0, 1000),
    );
  }
  if ((record.status === 'completed' || record.status === 'failed' || record.status === 'timeout') && !record.completedAt) {
    record.completedAt = new Date();
  }
  record.lastSyncedAt = new Date();
  await record.save();

  await applyExecutionSideEffects(companyId, executionId, engineExecution, {
    submittedBy: record.submittedBy,
    skipVendorIncrement: wasAlreadyCompleted,
  });
  return record;
}

export async function applyExecutionSideEffects(
  companyId: string,
  executionId: string,
  engineExecution: {
    status: string;
    invoiceIds?: string[];
    interrupt?: Record<string, unknown> | null;
    result?: Record<string, unknown> | null;
  },
  options: { submittedBy?: string | null; skipVendorIncrement?: boolean } = {},
): Promise<void> {
  const interrupt = engineExecution.interrupt;
  if (interrupt && (interrupt as { type?: string }).type === 'human_approval') {
    const approvals = ((interrupt as { approvals?: Array<Record<string, unknown>> }).approvals ?? []) as Array<{
      approvalId: string;
      invoiceId: string;
      invoiceNumber?: string | null;
      vendorName?: string | null;
      amountPaise?: number;
      currency?: string | null;
      reason?: string;
      assignedRole?: string;
    }>;
    for (const approval of approvals) {
      await ApprovalModel.updateOne(
        { companyId, approvalId: approval.approvalId },
        {
          $set: {
            invoiceId: approval.invoiceId,
            invoiceNumber: approval.invoiceNumber ?? null,
            vendorName: approval.vendorName ?? null,
            amountRupees: approval.amountPaise !== undefined ? approval.amountPaise / 100 : null,
            currency: approval.currency ?? null,
            reason: approval.reason ?? 'Manager approval required',
            assignedRole: approval.assignedRole ?? 'manager',
            workflowExecutionId: executionId,
          },
          $setOnInsert: {
            requestedBy: options.submittedBy ?? null,
            status: 'pending',
          },
        },
        { upsert: true },
      );
    }
    const engineIds = approvals.map((a) => a.invoiceId);
    if (engineIds.length) {
      const invoices = await InvoiceModel.find({ companyId, aiEngineInvoiceId: { $in: engineIds } });
      const byEngineId = new Map(invoices.map((inv) => [inv.aiEngineInvoiceId, inv]));
      for (const approval of approvals) {
        const invoice = byEngineId.get(approval.invoiceId);
        if (invoice) {
          await InvoiceModel.updateOne({ _id: invoice._id }, { $set: { status: 'pending_approval' } });
          await ApprovalModel.updateOne(
            { companyId, approvalId: approval.approvalId },
            {
              $set: {
                invoiceId: String(invoice._id),
                invoiceNumber: invoice.invoiceNumber ?? approval.invoiceNumber ?? null,
                vendorName: invoice.vendorName ?? approval.vendorName ?? null,
              },
            },
          );
        }
      }
    }
  }

  if (engineExecution.status === 'completed' && engineExecution.result) {
    const result = engineExecution.result as {
      report?: { data?: { invoices?: Array<Record<string, unknown>> } };
      approvals?: Array<{ approvalId: string; status: string; decidedBy?: string }>;
      reviewDecision?: { action: string; invoiceIds?: string[] };
    };
    const rows = result.report?.data?.invoices ?? [];
    for (const row of rows) {
      const engineInvoiceId = row.invoiceId as string;
      const status = row.status as string;
      const invoice = await InvoiceModel.findOne({ companyId, aiEngineInvoiceId: engineInvoiceId });
      if (!invoice) continue;
      const fields = row as {
        invoiceNumber?: string | null;
        vendorName?: string | null;
        vendorGstin?: string | null;
        invoiceDate?: string | null;
        dueDate?: string | null;
        grandTotal?: number | null;
        currency?: string | null;
      };
      const priorAiStatus = invoice.aiEngineStatus;
      await InvoiceModel.updateOne(
        { _id: invoice._id },
        {
          $set: {
            status: mapEngineStatus(status),
            invoiceNumber: fields.invoiceNumber ?? invoice.invoiceNumber,
            vendorName: fields.vendorName ?? invoice.vendorName,
            vendorGstin: fields.vendorGstin ?? invoice.vendorGstin,
            invoiceDate: fields.invoiceDate ?? invoice.invoiceDate,
            dueDate: fields.dueDate ?? invoice.dueDate,
            grandTotal: fields.grandTotal ?? invoice.grandTotal,
            currency: fields.currency ?? invoice.currency,
            aiEngineStatus: status,
          },
        },
      );

      const vendorName = fields.vendorName ?? invoice.vendorName;
      const alreadyCounted = options.skipVendorIncrement || ['approved', 'valid', 'verified'].includes(priorAiStatus ?? '');
      if (!alreadyCounted && vendorName && ['approved', 'valid', 'verified'].includes(status)) {
        await VendorModel.updateOne(
          { companyId, name: vendorName },
          {
            $inc: { invoiceCount: 1, totalBilledRupees: fields.grandTotal ?? 0 },
            $set: { ...(fields.vendorGstin ? { gstin: fields.vendorGstin } : {}) },
          },
          { upsert: true },
        );
      }
    }

    for (const approval of result.approvals ?? []) {
      await ApprovalModel.updateOne(
        { companyId, approvalId: approval.approvalId, status: 'pending' },
        {
          $set: {
            status: approval.status === 'approved' ? 'approved' : approval.status === 'rejected' ? 'rejected' : 'pending',
            decidedBy: approval.decidedBy ?? null,
            decidedAt: new Date(),
          },
        },
      );
    }
  }

  if (engineExecution.status === 'failed' || engineExecution.status === 'timeout') {
    if (engineExecution.invoiceIds?.length) {
      await InvoiceModel.updateMany(
        { companyId, aiEngineInvoiceId: { $in: engineExecution.invoiceIds }, status: 'processing' },
        { $set: { status: 'failed' } },
      );
    }
  }
}

function mapEngineStatus(status: string): string {
  switch (status) {
    case 'valid':
      return 'verified';
    case 'approved':
      return 'approved';
    case 'rejected':
      return 'rejected';
    case 'duplicate':
      return 'duplicate';
    case 'invalid':
      return 'invalid';
    case 'excluded':
      return 'excluded';
    case 'pending_approval':
      return 'pending_approval';
    default:
      return 'extracted';
  }
}

export function assertCanDecideApproval(
  user: { id: string; role: string; companyId: string },
  approval: {
    companyId: string;
    status: string;
    requestedBy: string | null;
  },
): void {
  if (approval.companyId !== user.companyId) throw new NotFoundError('Approval not found for this company');
  if (approval.status !== 'pending') {
    throw new BadRequestError(`Approval is already ${approval.status}`);
  }
  const rank = { viewer: 0, accountant: 1, manager: 2, admin: 3 }[user.role] ?? -1;
  if (rank < 2) {
    throw new BadRequestError('Requires manager or admin role');
  }
  if (approval.requestedBy && approval.requestedBy === user.id && user.role !== 'admin') {
    throw new BadRequestError('Cannot approve your own request');
  }
}
