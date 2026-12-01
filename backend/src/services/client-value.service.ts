import { createHash } from 'node:crypto';
import { CompanyModel } from '../models/company.model.js';
import { ClientSubscriptionModel } from '../models/client-subscription.model.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { DeliverableReportModel } from '../models/deliverable-report.model.js';
import { SubscriptionBillingLedgerModel } from '../models/subscription-billing-ledger.model.js';
import { ClientNotificationModel } from '../models/client-notification.model.js';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';

export interface ClientValueReport {
  firmId: string;
  clientCompanyId: string;
  clientName: string;
  generatedAt: string;
  healthScore: number;
  engagementScore: number;
  deliveryPerformanceScore: number;
  churnRiskScore: number;
  churnRiskLevel: 'low' | 'medium' | 'high';
  satisfactionIndicator: 'high' | 'moderate' | 'at_risk';
  revenueContribution: {
    activeSubscriptionsCount: number;
    estimatedMonthlyRecurringRupees: number;
    estimatedAnnualRunRateRupees: number;
    totalBilledRupees: number;
    totalCollectedRupees: number;
  };
  engagement: {
    totalServiceRequests: number;
    completedDeliverablesCount: number;
    overdueRequestsCount: number;
    missingDocumentRequestsCount: number;
    unresolvedNotificationsCount: number;
    daysSinceLastActivity: number;
    slaCompliancePercent: number;
  };
  riskFlags: string[];
  recommendations: string[];
  auditHash: string;
}

function estimateSubscriptionMonthlyRupees(
  billingCycle: string,
  priceMonthly?: number | null,
  priceAnnual?: number | null,
): number {
  const baseMonthly = typeof priceMonthly === 'number' && priceMonthly > 0 ? priceMonthly : 4999;
  if (billingCycle === 'annual') {
    const annual = typeof priceAnnual === 'number' && priceAnnual > 0 ? priceAnnual : baseMonthly * 10;
    return Math.round(annual / 12);
  }
  if (billingCycle === 'quarterly') {
    return Math.round((baseMonthly * 3) / 3);
  }
  return Math.round(baseMonthly);
}

export async function computeClientValueReport(
  firmId: string,
  clientCompanyId: string,
): Promise<ClientValueReport> {
  const [clientCompany, subscriptions, serviceRequests, deliverables, ledgerEntries, notifications] =
    await Promise.all([
      CompanyModel.findOne({ _id: clientCompanyId, firmId }).lean(),
      ClientSubscriptionModel.find({ firmId, clientCompanyId }).lean(),
      ServiceRequestModel.find({ firmId, clientCompanyId }).lean(),
      DeliverableReportModel.find({ firmId, clientCompanyId }).lean(),
      SubscriptionBillingLedgerModel.find({ firmId, clientCompanyId }).lean(),
      ClientNotificationModel.find({ firmId, clientCompanyId }).lean(),
    ]);

  const serviceIds = [...new Set(subscriptions.map((s) => s.serviceId))];
  const catalogDocs = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
  const catalogMap = new Map(catalogDocs.map((c) => [String(c._id), c]));

  const activeSubs = subscriptions.filter((s) => s.status === 'active' || s.status === 'trialing');
  const monthlyRecurringRupees = activeSubs.reduce((sum, sub) => {
    const svc = catalogMap.get(sub.serviceId) as { priceMonthly?: number; priceAnnual?: number } | undefined;
    return sum + estimateSubscriptionMonthlyRupees(sub.billingCycle, svc?.priceMonthly, svc?.priceAnnual);
  }, 0);

  const totalBilledRupees = ledgerEntries.reduce((sum, item) => sum + Number(item.totalAmountRupees || 0), 0);
  const totalCollectedRupees = ledgerEntries
    .filter((item) => item.status === 'paid')
    .reduce((sum, item) => sum + Number(item.totalAmountRupees || 0), 0);

  const nowMs = Date.now();
  const trackedRequests = serviceRequests.filter((r) => Boolean(r.slaDueAt));
  const breachedRequests = trackedRequests.filter(
    (r) => r.slaDueAt && new Date(r.slaDueAt).getTime() < nowMs && r.processingStatus !== 'COMPLETED',
  );
  const overdueRequestsCount = breachedRequests.length;

  const slaCompliancePercent =
    trackedRequests.length === 0
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(((trackedRequests.length - overdueRequestsCount) / trackedRequests.length) * 100),
          ),
        );

  const missingDocumentRequestsCount = serviceRequests.filter((sr) => {
    if (!['DRAFT', 'DOCS_PENDING', 'SUBMITTED', 'DOCUMENT_PENDING'].includes(sr.processingStatus)) return false;
    const svc = catalogMap.get(sr.serviceId);
    const reqDocs = svc?.requiredDocumentTypes ?? [];
    if (reqDocs.length === 0) return false;
    const uploaded = new Set((sr.inputDocuments ?? []).map((d) => d.documentType));
    return reqDocs.some((req) => !uploaded.has(req));
  }).length;

  const completedDeliverablesCount = deliverables.filter((d) =>
    ['DELIVERED', 'DOWNLOADED'].includes(d.deliveryStatus),
  ).length;

  const unresolvedNotificationsCount = notifications.filter(
    (n) => !Array.isArray(n.readBy) || n.readBy.length === 0,
  ).length;

  const timestamps = [
    ...serviceRequests.map((r) => new Date(r.updatedAt || r.createdAt).getTime()),
    ...deliverables.map((d) => new Date(d.updatedAt || d.createdAt).getTime()),
    ...subscriptions.map((s) => new Date(s.updatedAt || s.createdAt).getTime()),
  ].filter((t) => Number.isFinite(t) && t > 0);

  const latestActivityMs = timestamps.length > 0 ? Math.max(...timestamps) : nowMs;
  const daysSinceLastActivity = Math.max(0, Math.floor((nowMs - latestActivityMs) / (1000 * 60 * 60 * 24)));

  const totalServiceRequests = serviceRequests.length;
  const completionRatio =
    totalServiceRequests > 0
      ? completedDeliverablesCount / totalServiceRequests
      : activeSubs.length > 0
        ? 0.7
        : 0.5;

  const deliveryPerformanceScore = Math.max(
    0,
    Math.min(100, Math.round(completionRatio * 55 + (slaCompliancePercent / 100) * 45 - overdueRequestsCount * 12)),
  );

  const inactivityPenalty = daysSinceLastActivity > 30 ? 35 : daysSinceLastActivity > 14 ? 15 : 0;
  const engagementScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        activeSubs.length * 22 +
          totalServiceRequests * 8 +
          completedDeliverablesCount * 6 -
          inactivityPenalty -
          missingDocumentRequestsCount * 10,
      ),
    ),
  );

  const healthScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        deliveryPerformanceScore * 0.45 +
          engagementScore * 0.3 +
          slaCompliancePercent * 0.25 -
          unresolvedNotificationsCount * 3,
      ),
    ),
  );

  const churnRiskScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (100 - healthScore) * 0.55 +
          overdueRequestsCount * 12 +
          (daysSinceLastActivity > 21 ? 20 : daysSinceLastActivity > 10 ? 10 : 0) +
          (activeSubs.length === 0 ? 25 : 0),
      ),
    ),
  );

  const churnRiskLevel: 'low' | 'medium' | 'high' =
    churnRiskScore >= 60 ? 'high' : churnRiskScore >= 30 ? 'medium' : 'low';
  const satisfactionIndicator: 'high' | 'moderate' | 'at_risk' =
    healthScore >= 75 && overdueRequestsCount === 0
      ? 'high'
      : healthScore >= 50
        ? 'moderate'
        : 'at_risk';

  const riskFlags: string[] = [];
  const recommendations: string[] = [];
  if (overdueRequestsCount > 0) {
    riskFlags.push(`${overdueRequestsCount} overdue service request(s) breached SLA`);
    recommendations.push('Prioritize overdue requests in Expert Workbench and notify assigned specialists.');
  }
  if (missingDocumentRequestsCount > 0) {
    riskFlags.push(`${missingDocumentRequestsCount} request(s) missing required vault documents`);
    recommendations.push('Trigger automated document reminders to CLIENT_ADMIN for missing files.');
  }
  if (daysSinceLastActivity > 14) {
    riskFlags.push(`Client inactive in portal for ${daysSinceLastActivity} days`);
    recommendations.push('Schedule a check-in review with the client organization.');
  }
  if (activeSubs.length === 0) {
    riskFlags.push('No active subscriptions for this client');
    recommendations.push('Activate a subscription plan in the service catalog.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Client health is healthy; explore cross-domain service expansion.');
  }

  const generatedAt = new Date().toISOString();
  const auditHash = createHash('sha256')
    .update(
      JSON.stringify({
        firmId,
        clientCompanyId,
        healthScore,
        engagementScore,
        deliveryPerformanceScore,
        churnRiskScore,
        monthlyRecurringRupees,
        totalBilledRupees,
      }),
    )
    .digest('hex');

  return {
    firmId,
    clientCompanyId,
    clientName: clientCompany?.name ?? clientCompanyId,
    generatedAt,
    healthScore,
    engagementScore,
    deliveryPerformanceScore,
    churnRiskScore,
    churnRiskLevel,
    satisfactionIndicator,
    revenueContribution: {
      activeSubscriptionsCount: activeSubs.length,
      estimatedMonthlyRecurringRupees: monthlyRecurringRupees,
      estimatedAnnualRunRateRupees: monthlyRecurringRupees * 12,
      totalBilledRupees,
      totalCollectedRupees,
    },
    engagement: {
      totalServiceRequests,
      completedDeliverablesCount,
      overdueRequestsCount,
      missingDocumentRequestsCount,
      unresolvedNotificationsCount,
      daysSinceLastActivity,
      slaCompliancePercent,
    },
    riskFlags,
    recommendations,
    auditHash,
  };
}

export async function listFirmClientValueReports(firmId: string): Promise<ClientValueReport[]> {
  const clientCompanies = await CompanyModel.find({
    firmId,
    tenantType: 'client',
    status: { $ne: 'archived' },
  }).lean();

  const reports = await Promise.all(
    clientCompanies.map((c) => computeClientValueReport(firmId, String(c._id))),
  );
  return reports.sort((a, b) => a.healthScore - b.healthScore);
}
