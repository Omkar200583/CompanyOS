import { SlaPolicyModel, type ISlaPolicy } from '../models/sla-policy.model.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { emitNotification } from './notification.service.js';

export interface SlaItemSnapshot {
  serviceRequestId: string;
  clientCompanyId: string;
  title: string;
  requestedDomain: string;
  processingStatus: string;
  slaDueAt: string | null;
  status: 'on_track' | 'warning' | 'breached' | 'completed' | 'no_deadline';
  remainingMinutes: number | null;
  overdueMinutes: number | null;
}

export interface SlaComplianceReport {
  firmId: string;
  clientCompanyId: string | null;
  generatedAt: string;
  totalTrackedRequests: number;
  onTrackCount: number;
  warningCount: number;
  breachedCount: number;
  completedCount: number;
  slaCompliancePercent: number;
  items: SlaItemSnapshot[];
  policies: Array<Record<string, unknown>>;
}

export async function getSlaComplianceReport(
  firmId: string,
  clientCompanyId?: string | null,
  warningWindowMs = 4 * 60 * 60 * 1000,
): Promise<SlaComplianceReport> {
  const query: Record<string, unknown> = { firmId };
  if (clientCompanyId) query.clientCompanyId = clientCompanyId;

  const [requests, policies] = await Promise.all([
    ServiceRequestModel.find(query).lean(),
    SlaPolicyModel.find({ firmId, active: true }).lean(),
  ]);

  const nowMs = Date.now();
  let onTrackCount = 0;
  let warningCount = 0;
  let breachedCount = 0;
  let completedCount = 0;

  const items: SlaItemSnapshot[] = requests.map((sr) => {
    const srId = String(sr._id);
    if (sr.processingStatus === 'COMPLETED') {
      completedCount += 1;
      return {
        serviceRequestId: srId,
        clientCompanyId: sr.clientCompanyId,
        title: sr.title,
        requestedDomain: sr.requestedDomain,
        processingStatus: sr.processingStatus,
        slaDueAt: sr.slaDueAt ? new Date(sr.slaDueAt).toISOString() : null,
        status: 'completed',
        remainingMinutes: null,
        overdueMinutes: null,
      };
    }

    if (!sr.slaDueAt) {
      return {
        serviceRequestId: srId,
        clientCompanyId: sr.clientCompanyId,
        title: sr.title,
        requestedDomain: sr.requestedDomain,
        processingStatus: sr.processingStatus,
        slaDueAt: null,
        status: 'no_deadline',
        remainingMinutes: null,
        overdueMinutes: null,
      };
    }

    const dueMs = new Date(sr.slaDueAt).getTime();
    const diffMs = dueMs - nowMs;

    if (diffMs < 0) {
      breachedCount += 1;
      return {
        serviceRequestId: srId,
        clientCompanyId: sr.clientCompanyId,
        title: sr.title,
        requestedDomain: sr.requestedDomain,
        processingStatus: sr.processingStatus,
        slaDueAt: new Date(sr.slaDueAt).toISOString(),
        status: 'breached',
        remainingMinutes: 0,
        overdueMinutes: Math.max(1, Math.round(Math.abs(diffMs) / 60000)),
      };
    }

    if (diffMs <= warningWindowMs) {
      warningCount += 1;
      return {
        serviceRequestId: srId,
        clientCompanyId: sr.clientCompanyId,
        title: sr.title,
        requestedDomain: sr.requestedDomain,
        processingStatus: sr.processingStatus,
        slaDueAt: new Date(sr.slaDueAt).toISOString(),
        status: 'warning',
        remainingMinutes: Math.max(1, Math.round(diffMs / 60000)),
        overdueMinutes: null,
      };
    }

    onTrackCount += 1;
    return {
      serviceRequestId: srId,
      clientCompanyId: sr.clientCompanyId,
      title: sr.title,
      requestedDomain: sr.requestedDomain,
      processingStatus: sr.processingStatus,
      slaDueAt: new Date(sr.slaDueAt).toISOString(),
      status: 'on_track',
      remainingMinutes: Math.round(diffMs / 60000),
      overdueMinutes: null,
    };
  });

  const activeTracked = onTrackCount + warningCount + breachedCount + completedCount;
  const slaCompliancePercent =
    activeTracked === 0
      ? 100
      : Math.max(0, Math.min(100, Math.round(((activeTracked - breachedCount) / activeTracked) * 100)));

  return {
    firmId,
    clientCompanyId: clientCompanyId ?? null,
    generatedAt: new Date().toISOString(),
    totalTrackedRequests: activeTracked,
    onTrackCount,
    warningCount,
    breachedCount,
    completedCount,
    slaCompliancePercent,
    items,
    policies,
  };
}

export async function evaluateAndEmitSlaBreaches(
  firmId: string,
  clientCompanyId?: string | null,
): Promise<{ report: SlaComplianceReport; emittedAlerts: number }> {
  const report = await getSlaComplianceReport(firmId, clientCompanyId);
  let emittedAlerts = 0;

  for (const item of report.items) {
    if (item.status === 'breached') {
      const dedupeKey = `sla-breach:${item.serviceRequestId}`;
      await emitNotification({
        firmId,
        clientCompanyId: item.clientCompanyId,
        recipientScope: 'firm',
        type: 'SLA_BREACH',
        severity: 'critical',
        title: `SLA Breached: ${item.title}`,
        message: `Service request "${item.title}" breached SLA by ${item.overdueMinutes ?? 1} minute(s).`,
        serviceRequestId: item.serviceRequestId,
        dedupeKey,
        metadata: {
          overdueMinutes: item.overdueMinutes ?? 1,
          requestedDomain: item.requestedDomain,
          processingStatus: item.processingStatus,
        },
      });
      emittedAlerts += 1;
    } else if (item.status === 'warning') {
      const dedupeKey = `sla-warning:${item.serviceRequestId}`;
      await emitNotification({
        firmId,
        clientCompanyId: item.clientCompanyId,
        recipientScope: 'firm',
        type: 'SLA_WARNING',
        severity: 'warning',
        title: `SLA Warning (${item.remainingMinutes ?? 1}m left): ${item.title}`,
        message: `Service request "${item.title}" approaches SLA deadline in ${item.remainingMinutes ?? 1} minute(s).`,
        serviceRequestId: item.serviceRequestId,
        dedupeKey,
        metadata: {
          remainingMinutes: item.remainingMinutes ?? 1,
          requestedDomain: item.requestedDomain,
          processingStatus: item.processingStatus,
        },
      });
      emittedAlerts += 1;
    }
  }

  return { report, emittedAlerts };
}
