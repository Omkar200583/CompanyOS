import { ClientSubscriptionModel } from '../models/client-subscription.model.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { runSlaAndDocumentScan, type ScanSummary } from './notification.service.js';
import { markPastDueInvoicesOverdue, syncRenewalBillingLedger } from './billing-ledger.service.js';

export interface SchedulerTickReport {
  startedAt: string;
  completedAt: string;
  firmsProcessed: number;
  generatedNotifications: number;
  renewalLedgerInvoicesCreated: number;
  overdueInvoicesMarked: number;
  perFirm: Array<{
    firmId: string;
    scanSummary: ScanSummary;
    renewalLedgerInvoicesCreated: number;
    overdueInvoicesMarked: number;
  }>;
}

interface SchedulerState {
  intervalHandle: NodeJS.Timeout | null;
  intervalMs: number;
  isRunning: boolean;
  lastRunAt: string | null;
  lastError: string | null;
  lastReport: SchedulerTickReport | null;
  totalTicks: number;
}

const state: SchedulerState = {
  intervalHandle: null,
  intervalMs: 15 * 60 * 1000,
  isRunning: false,
  lastRunAt: null,
  lastError: null,
  lastReport: null,
  totalTicks: 0,
};

async function collectActiveFirmIds(targetFirmId?: string): Promise<string[]> {
  if (targetFirmId) return [targetFirmId];
  const [subFirms, reqFirms] = await Promise.all([
    ClientSubscriptionModel.distinct('firmId'),
    ServiceRequestModel.distinct('firmId'),
  ]);
  return [...new Set([...subFirms, ...reqFirms].filter((id): id is string => Boolean(id)))];
}

export async function runSchedulerTickOnce(options?: {
  firmId?: string;
  warningWindowMs?: number;
  renewalWindowDays?: number;
}): Promise<SchedulerTickReport> {
  const startedAt = new Date().toISOString();
  const firmIds = await collectActiveFirmIds(options?.firmId);
  const warningWindowMs = options?.warningWindowMs ?? 4 * 60 * 60 * 1000;
  const renewalWindowDays = options?.renewalWindowDays ?? 7;

  const perFirm: SchedulerTickReport['perFirm'] = [];
  let generatedNotifications = 0;
  let renewalLedgerInvoicesCreated = 0;
  let overdueInvoicesMarked = 0;

  for (const firmId of firmIds) {
    const scanSummary = await runSlaAndDocumentScan(firmId, null, warningWindowMs, renewalWindowDays);
    const ledgerCreated = await syncRenewalBillingLedger(firmId, null, renewalWindowDays);
    const overdueMarked = await markPastDueInvoicesOverdue(firmId, null);
    generatedNotifications += scanSummary.generatedNotifications;
    renewalLedgerInvoicesCreated += ledgerCreated;
    overdueInvoicesMarked += overdueMarked;
    perFirm.push({
      firmId,
      scanSummary,
      renewalLedgerInvoicesCreated: ledgerCreated,
      overdueInvoicesMarked: overdueMarked,
    });
  }

  const completedAt = new Date().toISOString();
  const report: SchedulerTickReport = {
    startedAt,
    completedAt,
    firmsProcessed: firmIds.length,
    generatedNotifications,
    renewalLedgerInvoicesCreated,
    overdueInvoicesMarked,
    perFirm,
  };

  state.lastRunAt = completedAt;
  state.lastError = null;
  state.lastReport = report;
  state.totalTicks += 1;

  return report;
}

export function startRenewalAndSlaScheduler(intervalMs = 15 * 60 * 1000): void {
  if (state.intervalHandle) return;
  state.intervalMs = Math.max(10_000, intervalMs);
  state.isRunning = true;

  state.intervalHandle = setInterval(() => {
    runSchedulerTickOnce().catch((err) => {
      state.lastError = err instanceof Error ? err.message : String(err);
    });
  }, state.intervalMs);

  if (typeof state.intervalHandle.unref === 'function') {
    state.intervalHandle.unref();
  }
}

export function stopRenewalAndSlaScheduler(): void {
  if (state.intervalHandle) {
    clearInterval(state.intervalHandle);
    state.intervalHandle = null;
  }
  state.isRunning = false;
}

export function getSchedulerStatus() {
  return {
    isRunning: state.isRunning,
    intervalMs: state.intervalMs,
    totalTicks: state.totalTicks,
    lastRunAt: state.lastRunAt,
    lastError: state.lastError,
    lastReport: state.lastReport,
  };
}


