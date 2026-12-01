import { FinanceRecordModel } from './finance.model.js';
import { InvoiceModel } from '../../models/invoice.model.js';
import type { TenantScope } from '../../middleware/tenant.middleware.js';

export async function getFinanceOverview(scope: TenantScope) {
  const filter: Record<string, unknown> = scope.isClientRole
    ? { firmId: scope.firmId, clientCompanyId: scope.companyId }
    : { firmId: scope.firmId };

  const [records, invoices] = await Promise.all([
    FinanceRecordModel.find(filter).sort({ createdAt: -1 }).limit(100).lean(),
    InvoiceModel.find({ companyId: scope.companyId }).sort({ createdAt: -1 }).limit(100).lean(),
  ]);

  const invoiceVolume = invoices.reduce((s, inv) => s + Number(inv.grandTotal || 0), 0);
  const reconciledCount = records.filter((r) => r.status === 'RECONCILED' || r.status === 'VERIFIED').length;
  const flaggedCount = records.filter((r) => r.status === 'FLAGGED').length;

  return {
    metrics: {
      processedInvoices: invoices.length,
      ledgerEntries: records.length,
      reconciledCount,
      flaggedCount,
      totalVolumeRupees: Math.round(invoiceVolume * 100) / 100,
    },
    records,
    invoices,
  };
}

export async function createFinanceEntry(
  scope: TenantScope,
  input: {
    recordType?: 'STATEMENT' | 'RECONCILIATION' | 'EXPENSE' | 'TRANSACTION';
    title: string;
    accountHead?: string;
    debitPaise?: number;
    creditPaise?: number;
    referenceId?: string;
  },
) {
  return FinanceRecordModel.create({
    firmId: scope.firmId,
    clientCompanyId: scope.companyId,
    recordType: input.recordType || 'TRANSACTION',
    title: input.title,
    accountHead: input.accountHead || 'Operating Expense',
    debitPaise: Math.max(0, Math.round(Number(input.debitPaise) || 0)),
    creditPaise: Math.max(0, Math.round(Number(input.creditPaise) || 0)),
    status: 'RECONCILED',
    referenceId: input.referenceId || null,
    verifiedBy: scope.userId,
  });
}
