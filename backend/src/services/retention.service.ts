import { ClientSubscriptionModel } from '../models/client-subscription.model.js';
import { CompanyModel } from '../models/company.model.js';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';
import { computeClientValueReport } from './client-value.service.js';
import { emitNotification } from './notification.service.js';

export interface RenewalCandidate {
  subscriptionId: string;
  clientCompanyId: string;
  clientName: string;
  serviceId: string;
  serviceName: string;
  billingCycle: string;
  status: string;
  renewalDate: string | null;
  daysUntilRenewal: number | null;
  isExpiringSoon: boolean;
  isPastDue: boolean;
  churnRiskScore: number;
  churnRiskLevel: 'low' | 'medium' | 'high';
  recommendedAction: string;
}

export interface RetentionSummary {
  firmId: string;
  clientCompanyId: string | null;
  generatedAt: string;
  windowDays: number;
  totalActiveSubscriptions: number;
  expiringSoonCount: number;
  pastDueCount: number;
  highChurnRiskCount: number;
  candidates: RenewalCandidate[];
}

export async function getRetentionSummary(
  firmId: string,
  clientCompanyId?: string | null,
  windowDays = 30,
): Promise<RetentionSummary> {
  const subQuery: Record<string, unknown> = {
    firmId,
    status: { $in: ['active', 'trialing', 'past_due'] },
  };
  if (clientCompanyId) subQuery.clientCompanyId = clientCompanyId;

  const subscriptions = await ClientSubscriptionModel.find(subQuery).lean();
  const clientIds = [...new Set(subscriptions.map((s) => s.clientCompanyId))];
  const serviceIds = [...new Set(subscriptions.map((s) => s.serviceId))];

  const [companies, services] = await Promise.all([
    CompanyModel.find({ _id: { $in: clientIds } }).lean(),
    ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean(),
  ]);

  const companyMap = new Map(companies.map((c) => [String(c._id), c.name]));
  const serviceMap = new Map(services.map((s) => [String(s._id), s.name]));

  const valueReports = await Promise.all(
    clientIds.map((cid) => computeClientValueReport(firmId, cid)),
  );
  const valueMap = new Map(valueReports.map((v) => [v.clientCompanyId, v]));

  const nowMs = Date.now();
  const windowMs = Math.max(1, windowDays) * 24 * 60 * 60 * 1000;

  let expiringSoonCount = 0;
  let pastDueCount = 0;

  const candidates: RenewalCandidate[] = subscriptions.map((sub) => {
    const subId = String(sub._id);
    const val = valueMap.get(sub.clientCompanyId);
    const churnRiskScore = val?.churnRiskScore ?? 0;
    const churnRiskLevel = val?.churnRiskLevel ?? 'low';

    const renewalRaw = sub.renewalDate ?? null;
    const renewalMs = renewalRaw ? new Date(renewalRaw).getTime() : null;
    const daysUntilRenewal =
      renewalMs !== null ? Math.ceil((renewalMs - nowMs) / (24 * 60 * 60 * 1000)) : null;

    const isPastDue = sub.status === 'past_due' || (renewalMs !== null && renewalMs < nowMs);
    const isExpiringSoon =
      !isPastDue && renewalMs !== null && renewalMs >= nowMs && renewalMs - nowMs <= windowMs;

    if (isPastDue) pastDueCount += 1;
    if (isExpiringSoon) expiringSoonCount += 1;

    let recommendedAction = 'Maintain standard check-in cadence before renewal.';
    if (isPastDue) {
      recommendedAction = 'Follow up immediately on overdue subscription renewal and invoice settlement.';
    } else if (churnRiskLevel === 'high') {
      recommendedAction = 'Schedule executive retention call and resolve open SLA/document blockers before renewal.';
    } else if (isExpiringSoon) {
      recommendedAction = 'Send renewal confirmation and present multi-service bundle upgrade.';
    }

    return {
      subscriptionId: subId,
      clientCompanyId: sub.clientCompanyId,
      clientName: companyMap.get(sub.clientCompanyId) ?? sub.clientCompanyId,
      serviceId: sub.serviceId,
      serviceName: serviceMap.get(sub.serviceId) ?? sub.serviceId,
      billingCycle: sub.billingCycle,
      status: sub.status,
      renewalDate: renewalRaw ? new Date(renewalRaw).toISOString() : null,
      daysUntilRenewal,
      isExpiringSoon,
      isPastDue,
      churnRiskScore,
      churnRiskLevel,
      recommendedAction,
    };
  });

  const highChurnRiskCount = valueReports.filter((v) => v.churnRiskLevel === 'high').length;

  return {
    firmId,
    clientCompanyId: clientCompanyId ?? null,
    generatedAt: new Date().toISOString(),
    windowDays,
    totalActiveSubscriptions: subscriptions.length,
    expiringSoonCount,
    pastDueCount,
    highChurnRiskCount,
    candidates: candidates.sort((a, b) => b.churnRiskScore - a.churnRiskScore),
  };
}

export async function triggerRenewalNotifications(
  firmId: string,
  clientCompanyId?: string | null,
  windowDays = 30,
): Promise<{ retention: RetentionSummary; notificationsSent: number }> {
  const retention = await getRetentionSummary(firmId, clientCompanyId, windowDays);
  let notificationsSent = 0;

  for (const c of retention.candidates) {
    if (!c.isExpiringSoon && !c.isPastDue && c.churnRiskLevel !== 'high') continue;

    const dedupeKey = `retention:${c.subscriptionId}:${c.renewalDate ? c.renewalDate.slice(0, 10) : 'active'}`;
    await emitNotification({
      firmId,
      clientCompanyId: c.clientCompanyId,
      recipientScope: 'all',
      type: 'SUBSCRIPTION_RENEWAL',
      severity: c.isPastDue || c.churnRiskLevel === 'high' ? 'critical' : 'warning',
      title: c.isPastDue
        ? `Renewal Overdue: ${c.serviceName}`
        : `Upcoming Renewal (${c.daysUntilRenewal ?? windowDays}d): ${c.serviceName}`,
      message: `${c.clientName} (${c.serviceName}, ${c.billingCycle}) — ${c.recommendedAction}`,
      dedupeKey,
      metadata: {
        subscriptionId: c.subscriptionId,
        daysUntilRenewal: c.daysUntilRenewal,
        churnRiskLevel: c.churnRiskLevel,
        churnRiskScore: c.churnRiskScore,
      },
    });
    notificationsSent += 1;
  }

  return { retention, notificationsSent };
}