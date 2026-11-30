import { computeCanonicalHash } from './types.js';

export interface ClientValueInputs {
  activeSubscriptionsCount: number;
  monthlyRecurringRevenueRupees: number;
  totalBilledRupees: number;
  totalServiceRequests: number;
  completedDeliverablesCount: number;
  overdueRequestsCount: number;
  missingDocumentRequestsCount: number;
  unresolvedNotificationsCount: number;
  daysSinceLastActivity: number;
  slaCompliancePercent: number;
}

export interface ClientValueOutputs {
  healthScore: number;
  engagementScore: number;
  deliveryPerformanceScore: number;
  churnRiskScore: number;
  churnRiskLevel: 'low' | 'medium' | 'high';
  estimatedAnnualRunRateRupees: number;
  satisfactionIndicator: 'high' | 'moderate' | 'at_risk';
  riskFlags: string[];
  recommendations: string[];
}

export function calculateClientValueMetrics(inputs: ClientValueInputs): {
  outputs: ClientValueOutputs;
  warnings: string[];
  auditHash: string;
} {
  const warnings: string[] = [];
  const slaCompliance = Math.max(0, Math.min(100, Number.isFinite(inputs.slaCompliancePercent) ? inputs.slaCompliancePercent : 100));
  const activeSubs = Math.max(0, Math.floor(inputs.activeSubscriptionsCount || 0));
  const mrr = Math.max(0, Math.round(inputs.monthlyRecurringRevenueRupees || 0));
  const billed = Math.max(0, Math.round(inputs.totalBilledRupees || 0));
  const totalReqs = Math.max(0, Math.floor(inputs.totalServiceRequests || 0));
  const completed = Math.max(0, Math.floor(inputs.completedDeliverablesCount || 0));
  const overdue = Math.max(0, Math.floor(inputs.overdueRequestsCount || 0));
  const missingDocs = Math.max(0, Math.floor(inputs.missingDocumentRequestsCount || 0));
  const unreadAlerts = Math.max(0, Math.floor(inputs.unresolvedNotificationsCount || 0));
  const inactiveDays = Math.max(0, Math.floor(inputs.daysSinceLastActivity || 0));

  const completionRatio = totalReqs > 0 ? completed / totalReqs : activeSubs > 0 ? 0.7 : 0.5;
  const deliveryRaw = completionRatio * 55 + (slaCompliance / 100) * 45 - overdue * 12;
  const deliveryPerformanceScore = Math.max(0, Math.min(100, Math.round(deliveryRaw)));

  const recencyPenalty = inactiveDays > 30 ? 35 : inactiveDays > 14 ? 15 : 0;
  const engagementRaw = Math.min(100, activeSubs * 22 + totalReqs * 8 + completed * 6 - recencyPenalty - missingDocs * 10);
  const engagementScore = Math.max(0, Math.min(100, Math.round(engagementRaw)));

  const healthRaw =
    deliveryPerformanceScore * 0.45 +
    engagementScore * 0.3 +
    slaCompliance * 0.25 -
    unreadAlerts * 3;
  const healthScore = Math.max(0, Math.min(100, Math.round(healthRaw)));

  const churnRaw =
    (100 - healthScore) * 0.55 +
    overdue * 12 +
    (inactiveDays > 21 ? 20 : inactiveDays > 10 ? 10 : 0) +
    (activeSubs === 0 ? 25 : 0);
  const churnRiskScore = Math.max(0, Math.min(100, Math.round(churnRaw)));

  const churnRiskLevel: ClientValueOutputs['churnRiskLevel'] =
    churnRiskScore >= 60 ? 'high' : churnRiskScore >= 30 ? 'medium' : 'low';

  const satisfactionIndicator: ClientValueOutputs['satisfactionIndicator'] =
    healthScore >= 75 && overdue === 0 ? 'high' : healthScore >= 50 ? 'moderate' : 'at_risk';

  const riskFlags: string[] = [];
  const recommendations: string[] = [];

  if (overdue > 0) {
    riskFlags.push(`${overdue} overdue service request(s) affecting delivery SLA`);
    recommendations.push('Prioritize overdue service requests in the Expert Workbench and review SLA due dates.');
  }
  if (missingDocs > 0) {
    riskFlags.push(`${missingDocs} service request(s) waiting on required client documents`);
    recommendations.push('Send targeted document upload reminders to CLIENT_ADMIN for missing vault files.');
  }
  if (inactiveDays > 14) {
    riskFlags.push(`No client portal activity for ${inactiveDays} days`);
    recommendations.push('Schedule a check-in with the client account owner to review upcoming filings and deliverables.');
  }
  if (activeSubs === 0) {
    riskFlags.push('No active service subscriptions found for client');
    recommendations.push('Assign an active recurring service subscription in the service catalog.');
  }
  if (churnRiskLevel === 'high') {
    warnings.push('Client is in high churn-risk band based on health score, overdue items, or inactivity.');
    recommendations.push('Escalate client account to firm leadership for a retention and SLA review.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Client health and SLA compliance are steady; evaluate upsell opportunities across additional service domains.');
  }

  const outputs: ClientValueOutputs = {
    healthScore,
    engagementScore,
    deliveryPerformanceScore,
    churnRiskScore,
    churnRiskLevel,
    estimatedAnnualRunRateRupees: mrr * 12,
    satisfactionIndicator,
    riskFlags,
    recommendations,
  };

  if (billed === 0 && totalReqs === 0) {
    warnings.push('Client has no recorded billing ledger entries or service requests yet.');
  }

  const auditHash = computeCanonicalHash({
    calculatorId: 'calc.client_value.v1',
    inputs: {
      activeSubscriptionsCount: activeSubs,
      monthlyRecurringRevenueRupees: mrr,
      totalBilledRupees: billed,
      totalServiceRequests: totalReqs,
      completedDeliverablesCount: completed,
      overdueRequestsCount: overdue,
      missingDocumentRequestsCount: missingDocs,
      unresolvedNotificationsCount: unreadAlerts,
      daysSinceLastActivity: inactiveDays,
      slaCompliancePercent: slaCompliance,
    },
    outputs,
  });

  return { outputs, warnings, auditHash };
}
