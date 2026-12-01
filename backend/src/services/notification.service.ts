import {
  ClientNotificationModel,
  type IClientNotification,
  type NotificationSeverity,
  type NotificationType,
} from '../models/client-notification.model.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';
import { ClientSubscriptionModel } from '../models/client-subscription.model.js';

export interface EmitNotificationInput {
  firmId: string;
  clientCompanyId: string;
  recipientScope?: 'firm' | 'client' | 'all';
  type: NotificationType;
  severity?: NotificationSeverity;
  title: string;
  message: string;
  serviceRequestId?: string | null;
  deliverableId?: string | null;
  dedupeKey?: string | null;
  metadata?: Record<string, unknown>;
}

export async function emitNotification(input: EmitNotificationInput): Promise<IClientNotification> {
  if (input.dedupeKey) {
    const existing = await ClientNotificationModel.findOne({
      firmId: input.firmId,
      dedupeKey: input.dedupeKey,
    });
    if (existing) {
      return existing;
    }
  }

  return ClientNotificationModel.create({
    firmId: input.firmId,
    clientCompanyId: input.clientCompanyId,
    recipientScope: input.recipientScope ?? 'all',
    type: input.type,
    severity: input.severity ?? 'info',
    title: input.title,
    message: input.message,
    serviceRequestId: input.serviceRequestId ?? null,
    deliverableId: input.deliverableId ?? null,
    dedupeKey: input.dedupeKey ?? null,
    readBy: [],
    metadata: input.metadata ?? {},
  });
}

export interface ScanSummary {
  scannedRequests: number;
  scannedSubscriptions: number;
  missingDocAlerts: number;
  slaWarningAlerts: number;
  slaBreachAlerts: number;
  renewalReminderAlerts: number;
  generatedNotifications: number;
}

function formatRenewalDayBucket(renewalDate: Date): string {
  return renewalDate.toISOString().slice(0, 10);
}

/**
 * Scans active/trialing client subscriptions approaching renewalDate (default 7 days)
 * and emits deduplicated SUBSCRIPTION_RENEWAL reminders.
 */
export async function scanSubscriptionRenewals(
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
  let createdAlerts = 0;

  for (const sub of subs) {
    if (!sub.renewalDate) continue;
    const dueMs = new Date(sub.renewalDate).getTime();
    const diffMs = dueMs - nowMs;
    if (diffMs > windowMs) continue;

    const subId = String(sub._id);
    const serviceName = serviceMap.get(sub.serviceId)?.name ?? 'Subscribed Service';
    const dayBucket = formatRenewalDayBucket(new Date(sub.renewalDate));
    const isOverdue = diffMs < 0;
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    const dedupeKey = `sub-renewal:${subId}:${dayBucket}`;

    const beforeCount = await ClientNotificationModel.countDocuments({ firmId, dedupeKey });
    await emitNotification({
      firmId,
      clientCompanyId: sub.clientCompanyId,
      recipientScope: 'all',
      type: 'SUBSCRIPTION_RENEWAL',
      severity: isOverdue ? 'critical' : daysRemaining <= 2 ? 'warning' : 'info',
      title: isOverdue
        ? `Subscription Renewal Overdue: ${serviceName}`
        : `Subscription Renewal in ${daysRemaining}d: ${serviceName}`,
      message: isOverdue
        ? `Your ${sub.billingCycle} plan (${sub.subscriptionPlan}) for ${serviceName} reached renewal on ${dayBucket}. Renew promptly to avoid uninterrupted-service holds.`
        : `Your ${sub.billingCycle} plan (${sub.subscriptionPlan}) for ${serviceName} renews on ${dayBucket} (${daysRemaining} day(s) remaining).`,
      serviceRequestId: null,
      deliverableId: null,
      dedupeKey,
      metadata: {
        subscriptionId: subId,
        serviceId: sub.serviceId,
        serviceName,
        billingCycle: sub.billingCycle,
        renewalDate: new Date(sub.renewalDate).toISOString(),
        daysRemaining,
        isOverdue,
      },
    });
    if (beforeCount === 0) createdAlerts += 1;
  }

  return createdAlerts;
}

/**
 * Automated SLA, Missing Document & Subscription Renewal Scanner.
 */
export async function runSlaAndDocumentScan(
  firmId: string,
  clientCompanyId?: string | null,
  warningWindowMs = 4 * 60 * 60 * 1000,
  renewalWindowDays = 7,
): Promise<ScanSummary> {
  const query: Record<string, unknown> = {
    firmId,
    processingStatus: { $in: ['DRAFT', 'DOCS_PENDING', 'IN_PROGRESS', 'AWAITING_EXPERT', 'SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'REQUEST_CHANGES'] },
  };
  if (clientCompanyId) {
    query.clientCompanyId = clientCompanyId;
  }

  const openRequests = await ServiceRequestModel.find(query).lean();
  const serviceIds = [...new Set(openRequests.map((r) => r.serviceId))];
  const services = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
  const serviceMap = new Map(services.map((s) => [String(s._id), s]));

  const nowMs = Date.now();
  let missingDocAlerts = 0;
  let slaWarningAlerts = 0;
  let slaBreachAlerts = 0;

  for (const sr of openRequests) {
    const srId = String(sr._id);
    const service = serviceMap.get(sr.serviceId);
    const requiredDocs = service?.requiredDocumentTypes ?? [];
    const uploadedTypes = new Set((sr.inputDocuments ?? []).map((d) => d.documentType));

    const missingTypes =
      (sr.inputDocuments ?? []).length === 0
        ? requiredDocs
        : requiredDocs.filter((reqType) => !uploadedTypes.has(reqType));

    if (missingTypes.length > 0 && ['DRAFT', 'DOCS_PENDING', 'SUBMITTED', 'DOCUMENT_PENDING'].includes(sr.processingStatus)) {
      const dedupeKey = `missing-docs:${srId}:${missingTypes.sort().join(',')}`;
      const beforeCount = await ClientNotificationModel.countDocuments({ firmId, dedupeKey });
      await emitNotification({
        firmId,
        clientCompanyId: sr.clientCompanyId,
        recipientScope: 'all',
        type: 'MISSING_DOCUMENTS',
        severity: 'warning',
        title: `Missing Documents: ${sr.title}`,
        message: `Required documents pending upload (${missingTypes.join(', ')}) before AI workflow execution can complete.`,
        serviceRequestId: srId,
        dedupeKey,
        metadata: { missingDocumentTypes: missingTypes, serviceDomain: sr.requestedDomain },
      });
      if (beforeCount === 0) missingDocAlerts += 1;
    }

    if (sr.slaDueAt) {
      const dueMs = new Date(sr.slaDueAt).getTime();
      const remainingMs = dueMs - nowMs;

      if (remainingMs < 0) {
        const dedupeKey = `sla-breach:${srId}`;
        const beforeCount = await ClientNotificationModel.countDocuments({ firmId, dedupeKey });
        await emitNotification({
          firmId,
          clientCompanyId: sr.clientCompanyId,
          recipientScope: 'firm',
          type: 'SLA_BREACH',
          severity: 'critical',
          title: `SLA Overdue: ${sr.title}`,
          message: `Service request exceeded its SLA target (${new Date(sr.slaDueAt).toISOString()}) in stage ${sr.processingStatus}. Immediate reviewer action required.`,
          serviceRequestId: srId,
          dedupeKey,
          metadata: { slaDueAt: sr.slaDueAt, processingStatus: sr.processingStatus },
        });
        if (beforeCount === 0) slaBreachAlerts += 1;
      } else if (remainingMs <= warningWindowMs) {
        const dedupeKey = `sla-warning:${srId}`;
        const beforeCount = await ClientNotificationModel.countDocuments({ firmId, dedupeKey });
        const minsLeft = Math.max(1, Math.round(remainingMs / 60000));
        await emitNotification({
          firmId,
          clientCompanyId: sr.clientCompanyId,
          recipientScope: 'firm',
          type: 'SLA_WARNING',
          severity: 'warning',
          title: `SLA Approaching (${minsLeft}m left): ${sr.title}`,
          message: `Service request SLA deadline is due within ${minsLeft} minute(s) while in ${sr.processingStatus}.`,
          serviceRequestId: srId,
          dedupeKey,
          metadata: { slaDueAt: sr.slaDueAt, minutesRemaining: minsLeft },
        });
        if (beforeCount === 0) slaWarningAlerts += 1;
      }
    }
  }

  const subQuery: Record<string, unknown> = {
    firmId,
    status: { $in: ['active', 'trialing'] },
  };
  if (clientCompanyId) subQuery.clientCompanyId = clientCompanyId;
  const scannedSubscriptions = await ClientSubscriptionModel.countDocuments(subQuery);
  const renewalReminderAlerts = await scanSubscriptionRenewals(firmId, clientCompanyId, renewalWindowDays);

  return {
    scannedRequests: openRequests.length,
    scannedSubscriptions,
    missingDocAlerts,
    slaWarningAlerts,
    slaBreachAlerts,
    renewalReminderAlerts,
    generatedNotifications: missingDocAlerts + slaWarningAlerts + slaBreachAlerts + renewalReminderAlerts,
  };
}

export interface NotifyUserInput {
  companyId: string | null;
  userId?: string | null;
  message: string;
  resourceType?: string;
  resourceId?: string;
  severity?: NotificationSeverity;
}

export async function notifyUser(input: NotifyUserInput): Promise<IClientNotification | null> {
  if (!input.companyId) return null;
  return emitNotification({
    firmId: input.companyId,
    clientCompanyId: input.companyId,
    recipientScope: 'firm',
    type: 'SUBSCRIPTION_RENEWAL',
    severity: input.severity ?? 'info',
    title: input.resourceType ? `Update (${input.resourceType})` : 'System Update',
    message: input.message,
    serviceRequestId: null,
    deliverableId: null,
    dedupeKey: null,
    metadata: {
      userId: input.userId ?? null,
      resourceType: input.resourceType ?? null,
      resourceId: input.resourceId ?? null,
    },
  });
}

