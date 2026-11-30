import { listFirmClientValueReports } from './client-value.service.js';
import { getSlaComplianceReport } from './sla-monitor.service.js';
import { getDocumentCollectionStatus } from './doc-collection.service.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { DeliverableReportModel } from '../models/deliverable-report.model.js';

export interface DomainPerformanceBreakdown {
  domain: string;
  totalRequests: number;
  completedRequests: number;
  completionRatePercent: number;
}

export interface BusinessInsightsReport {
  firmId: string;
  generatedAt: string;
  portfolio: {
    totalClients: number;
    averageHealthScore: number;
    highChurnRiskClients: number;
    totalMonthlyRecurringRupees: number;
    projectedAnnualRunRateRupees: number;
    totalBilledRupees: number;
    totalCollectedRupees: number;
    collectionRatePercent: number;
  };
  operations: {
    totalServiceRequests: number;
    deliveredReportsCount: number;
    slaCompliancePercent: number;
    breachedSlaCount: number;
    documentCompletenessPercent: number;
  };
  domainBreakdown: DomainPerformanceBreakdown[];
  atRiskClients: Array<{
    clientCompanyId: string;
    clientName: string;
    healthScore: number;
    churnRiskScore: number;
    churnRiskLevel: string;
    riskFlags: string[];
  }>;
}

export async function generateBusinessInsights(firmId: string): Promise<BusinessInsightsReport> {
  const [clientReports, slaReport, docSummary, allRequests, deliveredCount] = await Promise.all([
    listFirmClientValueReports(firmId),
    getSlaComplianceReport(firmId, null),
    getDocumentCollectionStatus(firmId, null),
    ServiceRequestModel.find({ firmId }).lean(),
    DeliverableReportModel.countDocuments({
      firmId,
      deliveryStatus: { $in: ['DELIVERED', 'DOWNLOADED'] },
    }),
  ]);

  const totalClients = clientReports.length;
  const averageHealthScore =
    totalClients === 0
      ? 100
      : Math.round(clientReports.reduce((s, c) => s + c.healthScore, 0) / totalClients);

  const highChurnRiskClients = clientReports.filter((c) => c.churnRiskLevel === 'high').length;
  const totalMonthlyRecurringRupees = clientReports.reduce(
    (s, c) => s + c.revenueContribution.estimatedMonthlyRecurringRupees,
    0,
  );
  const totalBilledRupees = clientReports.reduce(
    (s, c) => s + c.revenueContribution.totalBilledRupees,
    0,
  );
  const totalCollectedRupees = clientReports.reduce(
    (s, c) => s + c.revenueContribution.totalCollectedRupees,
    0,
  );
  const collectionRatePercent =
    totalBilledRupees === 0
      ? 100
      : Math.max(0, Math.min(100, Math.round((totalCollectedRupees / totalBilledRupees) * 100)));

  const domainMap = new Map<string, { total: number; completed: number }>();
  for (const sr of allRequests) {
    const dom = sr.requestedDomain || 'GENERAL';
    const current = domainMap.get(dom) ?? { total: 0, completed: 0 };
    current.total += 1;
    if (sr.processingStatus === 'COMPLETED') current.completed += 1;
    domainMap.set(dom, current);
  }

  const domainBreakdown: DomainPerformanceBreakdown[] = [...domainMap.entries()]
    .map(([domain, stats]) => ({
      domain,
      totalRequests: stats.total,
      completedRequests: stats.completed,
      completionRatePercent:
        stats.total === 0 ? 100 : Math.round((stats.completed / stats.total) * 100),
    }))
    .sort((a, b) => b.totalRequests - a.totalRequests);

  const atRiskClients = clientReports
    .filter((c) => c.churnRiskLevel !== 'low' || c.riskFlags.length > 0)
    .map((c) => ({
      clientCompanyId: c.clientCompanyId,
      clientName: c.clientName,
      healthScore: c.healthScore,
      churnRiskScore: c.churnRiskScore,
      churnRiskLevel: c.churnRiskLevel,
      riskFlags: c.riskFlags,
    }));

  return {
    firmId,
    generatedAt: new Date().toISOString(),
    portfolio: {
      totalClients,
      averageHealthScore,
      highChurnRiskClients,
      totalMonthlyRecurringRupees,
      projectedAnnualRunRateRupees: totalMonthlyRecurringRupees * 12,
      totalBilledRupees,
      totalCollectedRupees,
      collectionRatePercent,
    },
    operations: {
      totalServiceRequests: allRequests.length,
      deliveredReportsCount: deliveredCount,
      slaCompliancePercent: slaReport.slaCompliancePercent,
      breachedSlaCount: slaReport.breachedCount,
      documentCompletenessPercent: docSummary.averageCompletenessPercent,
    },
    domainBreakdown,
    atRiskClients,
  };
}