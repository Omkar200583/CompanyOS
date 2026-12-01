import { createHash, randomUUID } from 'node:crypto';
import {
  SubscriptionBillingLedgerModel,
  type BillingLedgerStatus,
  type ISubscriptionBillingLedger,
} from '../models/subscription-billing-ledger.model.js';
import { ClientSubscriptionModel } from '../models/client-subscription.model.js';
import mongoose from 'mongoose';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';

function computeCycleDays(cycle: 'monthly' | 'quarterly' | 'annual'): number {
  if (cycle === 'annual') return 365;
  if (cycle === 'quarterly') return 90;
  return 30;
}

function computeBaseAmountRupees(
  service: { priceMonthly?: number; priceAnnual?: number } | null | undefined,
  billingCycle: 'monthly' | 'quarterly' | 'annual',
): number {
  const monthly = Number(service?.priceMonthly ?? 4999);
  if (billingCycle === 'annual') {
    return Number(service?.priceAnnual ?? monthly * 10);
  }
  if (billingCycle === 'quarterly') {
    return monthly * 3;
  }
  return monthly;
}

function buildLedgerHash(payload: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function createSubscriptionLedgerEntry(params: {
  firmId: string;
  clientCompanyId: string;
  subscriptionId: string;
  serviceId: string;
  serviceName?: string;
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  amountRupees?: number;
  gstRatePercent?: number;
  billingReason?: 'initial_subscription' | 'renewal_reminder' | 'manual_adjustment';
  periodStart?: Date;
  dueDate?: Date;
  invoiceKeySuffix?: string;
}): Promise<ISubscriptionBillingLedger> {
  const service = mongoose.Types.ObjectId.isValid(params.serviceId) ? await ServiceCatalogModel.findById(params.serviceId).lean() : null;
  const resolvedServiceName = params.serviceName ?? service?.name ?? 'Subscribed Service';
  const baseAmount =
    typeof params.amountRupees === 'number'
      ? Math.max(0, Math.round(params.amountRupees))
      : computeBaseAmountRupees(service as { priceMonthly?: number; priceAnnual?: number } | null | undefined, params.billingCycle);
  const gstRatePercent = params.gstRatePercent ?? 18;
  const gstAmountRupees = Math.round((baseAmount * gstRatePercent) / 100);
  const totalAmountRupees = baseAmount + gstAmountRupees;

  const periodStart = params.periodStart ? new Date(params.periodStart) : new Date();
  const cycleDays = computeCycleDays(params.billingCycle);
  const periodEnd = new Date(periodStart.getTime() + cycleDays * 24 * 60 * 60 * 1000);
  const dueDate = params.dueDate ? new Date(params.dueDate) : new Date(periodStart.getTime() + 7 * 24 * 60 * 60 * 1000);

  const suffix =
    params.invoiceKeySuffix ??
    `${params.subscriptionId.slice(-6)}-${periodStart.toISOString().slice(0, 10).replace(/-/g, '')}`;
  const invoiceNumber = `INV-SUB-${suffix}`;

  const existing = await SubscriptionBillingLedgerModel.findOne({
    firmId: params.firmId,
    invoiceNumber,
  });
  if (existing) {
    return existing;
  }

  const ledgerId = `led_${randomUUID().slice(0, 12)}`;
  const auditHash = buildLedgerHash({
    ledgerId,
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    subscriptionId: params.subscriptionId,
    invoiceNumber,
    totalAmountRupees,
    periodStart: periodStart.toISOString(),
  });

  return SubscriptionBillingLedgerModel.create({
    ledgerId,
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    subscriptionId: params.subscriptionId,
    serviceId: params.serviceId,
    serviceName: resolvedServiceName,
    invoiceNumber,
    billingCycle: params.billingCycle,
    amountRupees: baseAmount,
    gstRatePercent,
    gstAmountRupees,
    totalAmountRupees,
    status: 'issued',
    billingReason: params.billingReason ?? 'initial_subscription',
    periodStart,
    periodEnd,
    dueDate,
    paidAt: null,
    auditHash,
  });
}

/**
 * Generates deduplicated renewal billing ledger entries for active/trialing subscriptions
 * whose renewalDate is within `reminderWindowDays` (default 7 days).
 */
export async function syncRenewalBillingLedger(
  firmId: string,
  clientCompanyId?: string | null,
  reminderWindowDays = 7,
): Promise<number> {
  const query: Record<string, unknown> = {
    firmId,
    status: { $in: ['active', 'trialing'] },
    renewalDate: { $ne: null },
  };
  if (clientCompanyId) {
    query.clientCompanyId = clientCompanyId;
  }

  const subs = await ClientSubscriptionModel.find(query).lean();
  const serviceIds = [...new Set(subs.map((s) => s.serviceId))];
  const services = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
  const serviceMap = new Map(services.map((s) => [String(s._id), s]));

  const nowMs = Date.now();
  const windowMs = reminderWindowDays * 24 * 60 * 60 * 1000;
  let createdCount = 0;

  for (const sub of subs) {
    if (!sub.renewalDate) continue;
    const renewalDate = new Date(sub.renewalDate);
    if (renewalDate.getTime() - nowMs > windowMs) continue;

    const subId = String(sub._id);
    const dayStamp = renewalDate.toISOString().slice(0, 10).replace(/-/g, '');
    const invoiceNumber = 'INV-SUB-REN-' + subId.slice(-6) + '-' + dayStamp;
    const alreadyExists = await SubscriptionBillingLedgerModel.exists({
      firmId,
      invoiceNumber,
    });
    if (alreadyExists) continue;

    await createSubscriptionLedgerEntry({
      firmId,
      clientCompanyId: sub.clientCompanyId,
      subscriptionId: subId,
      serviceId: sub.serviceId,
      serviceName: serviceMap.get(sub.serviceId)?.name,
      billingCycle: sub.billingCycle,
      billingReason: 'renewal_reminder',
      periodStart: renewalDate,
      dueDate: renewalDate,
      invoiceKeySuffix: `REN-${subId.slice(-6)}-${dayStamp}`,
    });
    createdCount += 1;
  }

  return createdCount;
}


export async function markPastDueInvoicesOverdue(
  firmId: string,
  clientCompanyId?: string | null,
  asOfDate = new Date(),
): Promise<number> {
  const filter: Record<string, unknown> = {
    firmId,
    status: 'issued',
    dueDate: { $lt: asOfDate },
  };
  if (clientCompanyId) {
    filter.clientCompanyId = clientCompanyId;
  }

  const res = await SubscriptionBillingLedgerModel.updateMany(filter, {
    $set: { status: 'overdue' },
  });
  return Number(res.modifiedCount ?? 0);
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function formatBillingLedgerCsv(entries: Array<Record<string, any>>): string {
  const headers = [
    'invoiceNumber',
    'ledgerId',
    'serviceName',
    'serviceId',
    'subscriptionId',
    'clientCompanyId',
    'billingCycle',
    'billingReason',
    'status',
    'amountRupees',
    'gstRatePercent',
    'gstAmountRupees',
    'totalAmountRupees',
    'periodStart',
    'periodEnd',
    'dueDate',
    'paidAt',
    'auditHash',
  ];

  const rows = entries.map((e) =>
    headers
      .map((h) => {
        const val = e[h];
        if (val instanceof Date) return escapeCsvCell(val.toISOString());
        return escapeCsvCell(val);
      })
      .join(','),
  );

  return [headers.join(','), ...rows].join('\r\n');
}

export async function listBillingLedger(params: {
  firmId: string;
  clientCompanyId?: string | null;
  status?: BillingLedgerStatus;
  subscriptionId?: string;
  limit?: number;
}) {
  const filter: Record<string, unknown> = { firmId: params.firmId };
  if (params.clientCompanyId) filter.clientCompanyId = params.clientCompanyId;
  if (params.status) filter.status = params.status;
  if (params.subscriptionId) filter.subscriptionId = params.subscriptionId;

  const entries = await SubscriptionBillingLedgerModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(params.limit ?? 100)
    .lean();

  const summary = entries.reduce(
    (acc, item) => {
      acc.totalInvoices += 1;
      acc.totalBilledRupees += Number(item.totalAmountRupees || 0);
      if (item.status === 'overdue') {
        acc.overdueCount += 1;
        acc.overdueAmountRupees += Number(item.totalAmountRupees || 0);
      }
      if (item.status === 'paid') {
        acc.paidCount += 1;
        acc.paidAmountRupees += Number(item.totalAmountRupees || 0);
      } else if (item.status === 'issued' || item.status === 'overdue') {
        acc.outstandingCount += 1;
        acc.outstandingAmountRupees += Number(item.totalAmountRupees || 0);
      }
      return acc;
    },
    {
      totalInvoices: 0,
      paidCount: 0,
      overdueCount: 0,
      overdueAmountRupees: 0,
      outstandingCount: 0,
      totalBilledRupees: 0,
      paidAmountRupees: 0,
      outstandingAmountRupees: 0,
    },
  );

  return { entries, summary };
}






