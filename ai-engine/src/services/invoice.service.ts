import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { InvoiceModel, type IInvoice, type InvoiceStatus } from '../models/invoice.model.js';
import { VendorModel, type IVendor } from '../models/vendor.model.js';
import { ApprovalModel, type IApproval, type ApprovalStatus } from '../models/approval.model.js';
import { AuditLogModel, type IAuditLog, type ActorType, type AuditLogModelType } from '../models/audit-log.model.js';
import { PolicyModel, type IPolicy, type IPolicyRules, DEFAULT_TEST_RULES } from '../models/policy.model.js';
import type { InvoicePayload } from '../schemas/workflow.schema.js';
import { NotFoundError, BadRequestError, ConflictError as ConflictErrorClass } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { ExtractedInvoice, VerificationResult, ComplianceResult } from '../schemas/invoice.schema.js';

export interface AuditEntryInput {
  actorType: ActorType;
  actorId: string;
  agent?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  executionId?: string | null;
  metadata?: Record<string, unknown>;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeInvoiceNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, '');
  return normalized || null;
}

export function normalizeVendorKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase().replace(/\s+/g, ' ');
  return normalized || null;
}

export function toObjectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new BadRequestError(`Invalid invoice id: ${id}`);
  }
  return new Types.ObjectId(id);
}

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

export async function createInvoiceFromPayload(
  companyId: string,
  payload: InvoicePayload,
  options: { uploadedBy: string; executionId?: string; externalRef?: string },
): Promise<IInvoice> {
  const buffer = Buffer.from(payload.contentBase64, 'base64');
  const checksum = createHash('sha256').update(buffer).digest('hex');
  return InvoiceModel.create({
    companyId,
    externalRef: options.externalRef,
    invoiceNumber: null,
    vendorName: null,
    file: {
      fileName: payload.fileName,
      mimeType: payload.mimeType,
      sizeBytes: payload.sizeBytes ?? buffer.length,
      checksum,
      contentBase64: payload.contentBase64,
    },
    status: 'created' as InvoiceStatus,
    workflowExecutionIds: options.executionId ? [options.executionId] : [],
  });
}

export async function attachExecutionToInvoice(
  companyId: string,
  invoiceId: string,
  executionId: string,
): Promise<void> {
  await InvoiceModel.updateOne(
    { _id: toObjectId(invoiceId), companyId },
    { $addToSet: { workflowExecutionIds: executionId } },
  );
}

export async function getInvoiceById(companyId: string, invoiceId: string): Promise<IInvoice> {
  const invoice = await InvoiceModel.findOne({ _id: toObjectId(invoiceId), companyId });
  if (!invoice) throw new NotFoundError(`Invoice ${invoiceId} not found for this company`);
  return invoice;
}

export async function getInvoicesByIds(companyId: string, invoiceIds: string[]): Promise<IInvoice[]> {
  const ids = invoiceIds.map((id) => toObjectId(id));
  const invoices = (await InvoiceModel.find({ _id: { $in: ids }, companyId })) as unknown as IInvoice[];
  const byId = new Map<string, IInvoice>(invoices.map((inv) => [String(inv._id), inv]));
  return invoiceIds.map((id) => byId.get(id)).filter((inv): inv is IInvoice => Boolean(inv));
}

export async function searchInvoices(
  companyId: string,
  criteria: {
    vendorName?: string | null;
    invoiceNumber?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    status?: string | null;
    minTotalPaise?: number | null;
    maxTotalPaise?: number | null;
    limit?: number;
  },
): Promise<Array<Pick<IInvoice, '_id' | 'invoiceNumber' | 'vendorName' | 'grandTotal' | 'currency' | 'invoiceDate' | 'status'>>> {
  const filter: Record<string, unknown> = { companyId };
  if (criteria.vendorName) {
    filter.vendorName = new RegExp(escapeRegex(criteria.vendorName.trim()), 'i');
  }
  if (criteria.invoiceNumber) {
    filter.invoiceNumber = new RegExp(escapeRegex(criteria.invoiceNumber.trim()), 'i');
  }
  if (criteria.status) {
    filter.status = criteria.status;
  }
  if (criteria.dateFrom || criteria.dateTo) {
    filter.invoiceDate = {
      ...(criteria.dateFrom ? { $gte: criteria.dateFrom } : {}),
      ...(criteria.dateTo ? { $lte: criteria.dateTo } : {}),
    };
  }
  if (criteria.minTotalPaise !== null && criteria.minTotalPaise !== undefined) {
    filter.grandTotal = { ...(filter.grandTotal as object ?? {}), $gte: criteria.minTotalPaise / 100 };
  }
  if (criteria.maxTotalPaise !== null && criteria.maxTotalPaise !== undefined) {
    filter.grandTotal = { ...(filter.grandTotal as object ?? {}), $lte: criteria.maxTotalPaise / 100 };
  }
  const docs = await InvoiceModel.find(filter)
    .select('_id invoiceNumber vendorName grandTotal currency invoiceDate status')
    .sort({ createdAt: -1 })
    .limit(Math.min(criteria.limit ?? 20, 100))
    .lean();
  return docs as unknown as Array<Pick<IInvoice, '_id' | 'invoiceNumber' | 'vendorName' | 'grandTotal' | 'currency' | 'invoiceDate' | 'status'>>;
}

export async function updateInvoiceExtraction(
  invoiceId: string,
  extraction: ExtractedInvoice,
  companyId?: string,
): Promise<void> {
  const filter = companyId ? { _id: toObjectId(invoiceId), companyId } : { _id: toObjectId(invoiceId) };
  const invoice = await InvoiceModel.findOne(filter);
  if (!invoice) throw new NotFoundError(`Invoice ${invoiceId} not found`);
  for (const [key, value] of Object.entries(extraction)) {
    if (key === 'extractionSource' || key === 'extractionMethod' || key === 'lineItems') continue;
    (invoice as unknown as Record<string, unknown>)[key] = value;
  }
  invoice.lineItems = extraction.lineItems;
  invoice.extraction = { ...extraction, extractedAt: new Date().toISOString() };
  if (invoice.status === 'created' || invoice.status === 'processing') {
    invoice.status = 'extracted';
  }
  await invoice.save();
}

export async function updateInvoiceVerification(
  invoiceId: string,
  verification: VerificationResult,
  companyId?: string,
): Promise<void> {
  const filter = companyId ? { _id: toObjectId(invoiceId), companyId } : { _id: toObjectId(invoiceId) };
  await InvoiceModel.updateOne(filter, {
    $set: {
      verification: { ...verification, verifiedAt: verification.verifiedAt },
      status: verification.status as InvoiceStatus,
    },
  });
}

export async function updateInvoiceCompliance(
  invoiceId: string,
  compliance: ComplianceResult,
  companyId?: string,
): Promise<void> {
  const filter = companyId ? { _id: toObjectId(invoiceId), companyId } : { _id: toObjectId(invoiceId) };
  const invoice = await InvoiceModel.findOne(filter);
  if (!invoice) throw new NotFoundError(`Invoice ${invoiceId} not found`);
  invoice.compliance = { ...compliance, checkedAt: compliance.checkedAt };
  if (compliance.requiresApproval && invoice.status !== 'excluded') {
    invoice.status = 'pending_approval';
  }
  await invoice.save();
}

export async function setInvoiceStatus(
  invoiceId: string,
  status: InvoiceStatus,
  companyId?: string,
): Promise<void> {
  const filter = companyId ? { _id: toObjectId(invoiceId), companyId } : { _id: toObjectId(invoiceId) };
  await InvoiceModel.updateOne(filter, { $set: { status } });
}

export async function findFileChecksumDuplicate(
  companyId: string,
  checksum: string,
  excludeInvoiceId?: string,
): Promise<IInvoice | null> {
  const filter: Record<string, unknown> = { companyId, 'file.checksum': checksum };
  if (excludeInvoiceId) filter._id = { $ne: toObjectId(excludeInvoiceId) };
  return InvoiceModel.findOne(filter);
}

export interface DuplicateHit {
  invoiceId: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  grandTotal: number | null;
  currency: string | null;
  createdAt: string | null;
}

export async function findDuplicateCandidates(
  companyId: string,
  candidate: {
    invoiceId?: string;
    checksum?: string | null;
    invoiceNumber: string | null;
    vendorName: string | null;
    createdAt?: Date | null;
  },
  duplicateWindowDays: number,
): Promise<DuplicateHit[]> {
  const hits: DuplicateHit[] = [];
  const windowStart = new Date(Date.now() - duplicateWindowDays * 24 * 60 * 60 * 1000);

  const exclusion = candidate.invoiceId ? { _id: { $ne: toObjectId(candidate.invoiceId) } } : {};
  const baseFilter = {
    companyId,
    status: { $nin: ['excluded', 'archived'] },
    createdAt: { $gte: windowStart },
    ...exclusion,
  };

  const earlierThan: Record<string, unknown> = candidate.createdAt
    ? {
        $or: [
          { createdAt: { $lt: candidate.createdAt } },
          {
            createdAt: { $lte: candidate.createdAt },
            ...(candidate.invoiceId ? { _id: { $lt: toObjectId(candidate.invoiceId) } } : {}),
          },
        ],
      }
    : {};

  if (candidate.checksum) {
    const fileDup = await InvoiceModel.findOne({ ...baseFilter, ...earlierThan, 'file.checksum': candidate.checksum }).lean();
    if (fileDup) {
      hits.push(toDuplicateHit(fileDup as unknown as IInvoice));
    }
  }

  const invoiceNumber = normalizeInvoiceNumber(candidate.invoiceNumber);
  const vendorKey = normalizeVendorKey(candidate.vendorName);
  if (invoiceNumber && vendorKey) {
    const matches = await InvoiceModel.find({
      ...baseFilter,
      ...earlierThan,
      invoiceNumber: new RegExp(`^${escapeRegex(invoiceNumber)}$`, 'i'),
      vendorName: new RegExp(`^${escapeRegex(vendorKey)}$`, 'i'),
    })
      .limit(10)
      .lean();
    for (const match of matches) {
      if (candidate.checksum && match.file?.checksum === candidate.checksum) continue;
      hits.push(toDuplicateHit(match as unknown as IInvoice));
    }
  }

  const seen = new Set<string>();
  return hits.filter((hit) => (seen.has(hit.invoiceId) ? false : (seen.add(hit.invoiceId), true)));
}

function toDuplicateHit(doc: IInvoice | Record<string, unknown>): DuplicateHit {
  const d = doc as unknown as IInvoice & { _id: { toString(): string }; createdAt?: Date };
  return {
    invoiceId: String(d._id),
    invoiceNumber: d.invoiceNumber ?? null,
    vendorName: d.vendorName ?? null,
    grandTotal: d.grandTotal ?? null,
    currency: d.currency ?? null,
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
  };
}

/* ------------------------------------------------------------------ */
/* Vendors                                                             */
/* ------------------------------------------------------------------ */

export async function upsertVendorFromInvoice(
  companyId: string,
  input: { name: string; gstin: string | null; amountPaise: number },
): Promise<IVendor> {
  const nameKey = normalizeVendorKey(input.name);
  if (!nameKey) throw new BadRequestError('Vendor name is required');
  return VendorModel.findOneAndUpdate(
    { companyId, nameKey },
    {
      $inc: { invoiceCount: 1, totalBilledPaise: input.amountPaise },
      $set: { lastSeenAt: new Date(), ...(input.gstin ? { gstin: input.gstin } : {}) },
      $setOnInsert: { name: input.name.trim(), firstSeenAt: new Date() },
    },
    { new: true, upsert: true },
  );
}

export async function searchVendors(companyId: string, query: string | null, limit = 20): Promise<IVendor[]> {
  const filter: Record<string, unknown> = { companyId };
  if (query && query.trim()) {
    filter.$or = [
      { nameKey: new RegExp(escapeRegex(query.trim().toLowerCase()), 'i') },
      { gstin: new RegExp(`^${escapeRegex(query.trim().toUpperCase())}`, 'i') },
    ];
  }
  return VendorModel.find(filter).sort({ totalBilledPaise: -1 }).limit(Math.min(limit, 100));
}

export async function listCompanyInvoices(companyId: string, limit = 500): Promise<IInvoice[]> {
  return (await InvoiceModel.find({ companyId }).sort({ createdAt: 1 }).limit(limit)) as unknown as IInvoice[];
}

/* ------------------------------------------------------------------ */
/* Approvals                                                           */
/* ------------------------------------------------------------------ */

export async function createApprovalRecord(input: {
  companyId: string;
  invoiceId: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  amountPaise: number;
  currency: string | null;
  reason: string;
  assignedRole: 'manager' | 'admin';
  requestedBy: string;
  workflowExecutionId: string | null;
}): Promise<IApproval> {
  return ApprovalModel.create({
    approvalId: randomUUID(),
    companyId: input.companyId,
    invoiceId: input.invoiceId,
    invoiceNumber: input.invoiceNumber,
    vendorName: input.vendorName,
    amountPaise: input.amountPaise,
    currency: input.currency,
    reason: input.reason,
    assignedRole: input.assignedRole,
    requestedBy: input.requestedBy,
    workflowExecutionId: input.workflowExecutionId,
    status: 'pending' as ApprovalStatus,
    decidedBy: null,
    decidedAt: null,
  });
}

export async function getApprovalById(companyId: string, approvalId: string): Promise<IApproval> {
  const approval = await ApprovalModel.findOne({ companyId, approvalId });
  if (!approval) throw new NotFoundError(`Approval ${approvalId} not found for this company`);
  return approval;
}

export async function getApprovalByInvoiceId(companyId: string, invoiceId: string): Promise<IApproval | null> {
  return ApprovalModel.findOne({ companyId, invoiceId }).sort({ createdAt: -1 });
}

export async function updateApprovalDecision(
  companyId: string,
  approvalId: string,
  patch: { status: 'approved' | 'rejected'; decidedBy: string; comment?: string | null },
): Promise<IApproval> {
  const approval = await ApprovalModel.findOneAndUpdate(
    { companyId, approvalId, status: 'pending' },
    {
      $set: {
        status: patch.status,
        decidedBy: patch.decidedBy,
        decisionComment: patch.comment ?? null,
        decidedAt: new Date(),
      },
    },
    { new: true },
  );
  if (!approval) {
    throw new ConflictErrorClass(`Approval ${approvalId} is not pending (already decided or cancelled)`);
  }
  return approval;
}

export async function listPendingApprovals(companyId: string, workflowExecutionId?: string | null): Promise<IApproval[]> {
  const filter: Record<string, unknown> = { companyId, status: 'pending' };
  if (workflowExecutionId) filter.workflowExecutionId = workflowExecutionId;
  return ApprovalModel.find(filter).sort({ createdAt: 1 });
}

/* ------------------------------------------------------------------ */
/* Audit log (hash-chained, serialized per company)                    */
/* ------------------------------------------------------------------ */

const auditQueues = new Map<string, Promise<unknown>>();

export async function appendAudit(companyId: string, entry: AuditEntryInput): Promise<IAuditLog> {
  const previous = auditQueues.get(companyId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const last = await AuditLogModel.findOne({ companyId }).sort({ createdAt: -1, _id: -1 });
    const previousHash = last?.hash ?? 'GENESIS';
    const hashable = {
      action: entry.action,
      actorType: entry.actorType,
      actorId: entry.actorId,
      agent: entry.agent ?? null,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      executionId: entry.executionId ?? null,
      metadata: entry.metadata ?? {},
    };
    const hash = (AuditLogModel as unknown as AuditLogModelType).computeHash(previousHash, hashable);
    return AuditLogModel.create({
      companyId,
      executionId: entry.executionId ?? null,
      actorType: entry.actorType,
      actorId: entry.actorId,
      agent: entry.agent ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      metadata: entry.metadata ?? {},
      previousHash,
      hash,
    });
  });

  auditQueues.set(companyId, next);
  try {
    return await next;
  } finally {
    if (auditQueues.get(companyId) === next) {
      auditQueues.delete(companyId);
    }
  }
}

export async function listAuditLogs(
  companyId: string,
  filter: { action?: string; resourceType?: string; executionId?: string; limit?: number } = {},
): Promise<IAuditLog[]> {
  const query: Record<string, unknown> = { companyId };
  if (filter.action) query.action = filter.action;
  if (filter.resourceType) query.resourceType = filter.resourceType;
  if (filter.executionId) query.executionId = filter.executionId;
  return AuditLogModel.find(query).sort({ createdAt: -1 }).limit(Math.min(filter.limit ?? 100, 500));
}

/* ------------------------------------------------------------------ */
/* Policies                                                            */
/* ------------------------------------------------------------------ */

export async function getOrCreateActivePolicy(companyId: string): Promise<IPolicy> {
  const existing = await PolicyModel.findOne({ companyId, active: true }).sort({ version: -1 });
  if (existing) return existing;
  logger.info({ companyId }, 'No active policy found; seeding default policy');
  return PolicyModel.create({
    companyId,
    name: 'default-expense-policy',
    version: 1,
    active: true,
    rules: DEFAULT_TEST_RULES,
  });
}

export async function getPolicyRules(companyId: string): Promise<IPolicyRules> {
  const policy = await getOrCreateActivePolicy(companyId);
  return policy.rules;
}
