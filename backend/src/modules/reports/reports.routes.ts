import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth, requireCompany, type AuthedRequest } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { reportQuerySchema, exportQuerySchema } from '../../validators/report.validators.js';
import { InvoiceModel } from '../../models/invoice.model.js';
import { ReportModel, type ReportType } from '../../models/report.model.js';
import { writeAudit } from '../../models/audit-log.model.js';

export const reportsRouter = Router();

const EXPENSE_STATUSES = new Set(['extracted', 'verified', 'pending_approval', 'approved']);

function qString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function toPaise(rupees: number | null | undefined): number {
  return Math.round((rupees ?? 0) * 100);
}
function toRupees(paise: number): number {
  return paise / 100;
}

function monthRegex(month?: string): Record<string, unknown> {
  if (!month) return {};
  const escaped = month.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { invoiceDate: { $regex: `^${escaped}-` } };
}

interface VendorTotals {
  vendorName: string;
  invoiceCount: number;
  totalRupees: number;
  approvedRupees: number;
  pendingRupees: number;
}

function vendorTotals(rows: Array<{ vendorName: string | null; grandTotal: number | null; status: string }>): VendorTotals[] {
  const map = new Map<string, { count: number; total: number; approved: number; pending: number }>();
  for (const row of rows) {
    const vendor = row.vendorName ?? 'Unknown vendor';
    const entry = map.get(vendor) ?? { count: 0, total: 0, approved: 0, pending: 0 };
    entry.count += 1;
    entry.total += toPaise(row.grandTotal);
    if (row.status === 'approved') entry.approved += toPaise(row.grandTotal);
    if (row.status === 'pending_approval') entry.pending += toPaise(row.grandTotal);
    map.set(vendor, entry);
  }
  return [...map.entries()]
    .map(([vendorName, v]) => ({
      vendorName,
      invoiceCount: v.count,
      totalRupees: toRupees(v.total),
      approvedRupees: toRupees(v.approved),
      pendingRupees: toRupees(v.pending),
    }))
    .sort((a, b) => b.totalRupees - a.totalRupees);
}

function statusBreakdown(rows: Array<{ status: string; grandTotal: number | null }>): Record<string, { count: number; totalRupees: number }> {
  const out: Record<string, { count: number; totalRupees: number }> = {};
  for (const row of rows) {
    const entry = out[row.status] ?? { count: 0, totalRupees: 0 };
    entry.count += 1;
    entry.totalRupees = toRupees(toPaise(entry.totalRupees) + toPaise(row.grandTotal));
    out[row.status] = entry;
  }
  return out;
}

async function persistReport(params: {
  companyId: string;
  userId: string;
  type: ReportType;
  month: string | null;
  content: Record<string, unknown>;
}): Promise<unknown> {
  return ReportModel.create({
    companyId: params.companyId,
    type: params.type,
    month: params.month,
    generatedBy: params.userId,
    content: params.content,
  });
}

reportsRouter.get('/reports/monthly', requireAuth, requireCompany, validate(reportQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const month = qString(req.query.month) ?? new Date().toISOString().slice(0, 7);
  const invoices = await InvoiceModel.find({ companyId: user.companyId, ...monthRegex(month) });
  const allRows = invoices.map((inv) => ({ vendorName: inv.vendorName, grandTotal: inv.grandTotal, status: inv.status, invoiceNumber: inv.invoiceNumber }));
  const expenseRows = allRows.filter((r) => EXPENSE_STATUSES.has(r.status));

  const totalPaise = expenseRows.reduce((sum, r) => sum + toPaise(r.grandTotal), 0);
  const approvedPaise = expenseRows.filter((r) => r.status === 'approved').reduce((sum, r) => sum + toPaise(r.grandTotal), 0);
  const pendingPaise = expenseRows.filter((r) => r.status === 'pending_approval').reduce((sum, r) => sum + toPaise(r.grandTotal), 0);
  const content = {
    month,
    currency: 'INR',
    invoiceCount: expenseRows.length,
    totalRupees: toRupees(totalPaise),
    approvedRupees: toRupees(approvedPaise),
    pendingApprovalRupees: toRupees(pendingPaise),
    statusBreakdown: statusBreakdown(allRows),
    vendorSummary: vendorTotals(expenseRows),
    generatedFrom: 'backend invoice ledger',
  };
  const report = await persistReport({ companyId: user.companyId!, userId: String(user._id), type: 'monthly', month, content });
  await writeAudit({
    companyId: user.companyId!,
    actor: { userId: String(user._id), email: user.email, role: user.role },
    action: 'report.monthly_generated',
    resourceType: 'report',
    resourceId: String((report as { _id: unknown })._id),
    metadata: { month, invoiceCount: expenseRows.length },
    ip: req.ip ?? null,
  });
  res.json({ ok: true, report });
}));

reportsRouter.get('/reports/expenses', requireAuth, requireCompany, validate(reportQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const month = qString(req.query.month) ?? null;
  const invoices = await InvoiceModel.find({ companyId: user.companyId, ...monthRegex(month ?? undefined) });
  const expenseRows = invoices
    .filter((inv) => EXPENSE_STATUSES.has(inv.status))
    .map((inv) => ({ vendorName: inv.vendorName, grandTotal: inv.grandTotal, status: inv.status }));
  const vendorSummary = vendorTotals(expenseRows);
  const content = {
    month,
    currency: 'INR',
    invoiceCount: expenseRows.length,
    totalRupees: toRupees(expenseRows.reduce((sum, r) => sum + toPaise(r.grandTotal), 0)),
    vendorSummary,
  };
  const report = await persistReport({ companyId: user.companyId!, userId: String(user._id), type: 'expenses', month, content });
  res.json({ ok: true, report });
}));

reportsRouter.get('/reports/compliance', requireAuth, requireCompany, validate(reportQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const month = qString(req.query.month) ?? null;
  const invoices = await InvoiceModel.find({ companyId: user.companyId, ...monthRegex(month ?? undefined) });
  const rows = invoices.map((inv) => ({ vendorName: inv.vendorName, grandTotal: inv.grandTotal, status: inv.status, invoiceNumber: inv.invoiceNumber }));
  const byStatus = statusBreakdown(rows);
  const content = {
    month,
    invoiceCount: rows.length,
    statusBreakdown: byStatus,
    duplicates: byStatus.duplicate?.count ?? 0,
    invalid: byStatus.invalid?.count ?? 0,
    pendingApprovals: byStatus.pending_approval?.count ?? 0,
    approved: byStatus.approved?.count ?? 0,
    warnings: [
      ...(byStatus.duplicate?.count ? [`${byStatus.duplicate.count} duplicate invoice(s) detected`] : []),
      ...(byStatus.invalid?.count ? [`${byStatus.invalid.count} invalid invoice(s) need review`] : []),
      ...(byStatus.pending_approval?.count ? [`${byStatus.pending_approval.count} invoice(s) awaiting manager approval`] : []),
    ],
    note: 'This summary reflects workflow outcomes; it is not a legal or tax certification.',
  };
  const report = await persistReport({ companyId: user.companyId!, userId: String(user._id), type: 'compliance', month, content });
  res.json({ ok: true, report });
}));

reportsRouter.get('/reports/export', requireAuth, requireCompany, validate(exportQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const user = (req as AuthedRequest).user;
  const month = qString(req.query.month) ?? null;
  const format = qString(req.query.format) ?? 'csv';
  const type = qString(req.query.type) ?? 'expenses';
  const filter: Record<string, unknown> = { companyId: user.companyId, ...monthRegex(month ?? undefined) };
  const invoices = await InvoiceModel.find(filter).sort({ createdAt: -1 });

  if (format === 'json') {
    res.json({ ok: true, type, month, count: invoices.length, invoices: invoices.map((inv) => serializeRow(inv)) });
    return;
  }

  const header = ['invoiceNumber', 'vendorName', 'vendorGstin', 'invoiceDate', 'dueDate', 'grandTotal', 'currency', 'status'];
  const escape = (value: unknown): string => {
    const s = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  for (const inv of invoices) {
    const row = serializeRow(inv) as Record<string, unknown>;
    lines.push(header.map((h) => escape(row[h])).join(','));
  }
  const filename = `invoices-${type}${month ? `-${month}` : ''}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\n'));
}));

function serializeRow(inv: {
  invoiceNumber: string | null;
  vendorName: string | null;
  vendorGstin: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  grandTotal: number | null;
  currency: string | null;
  status: string;
  createdAt: Date;
}) {
  return {
    invoiceNumber: inv.invoiceNumber,
    vendorName: inv.vendorName,
    vendorGstin: inv.vendorGstin,
    invoiceDate: inv.invoiceDate,
    dueDate: inv.dueDate,
    grandTotal: inv.grandTotal,
    currency: inv.currency,
    status: inv.status,
    createdAt: inv.createdAt,
  };
}
