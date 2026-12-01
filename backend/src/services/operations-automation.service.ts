import { randomUUID } from 'node:crypto';
import { RecurringTaskModel, type IRecurringTask, type TaskCadence } from '../models/recurring-task.model.js';
import { ServiceRequestModel } from '../models/service-request.model.js';
import { NotFoundError } from '../utils/errors.js';

export function computeNextRunDate(fromDate: Date, cadence: TaskCadence): Date {
  const days =
    cadence === 'daily'
      ? 1
      : cadence === 'weekly'
        ? 7
        : cadence === 'quarterly'
          ? 90
          : cadence === 'annual'
            ? 365
            : 30;
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000);
}

export async function executeRecurringTask(
  firmId: string,
  taskId: string,
  triggeredBy: string,
): Promise<{ task: IRecurringTask; createdServiceRequestId: string }> {
  const task = await RecurringTaskModel.findOne({ _id: taskId, firmId });
  if (!task) {
    throw new NotFoundError('Recurring operation schedule not found.');
  }

  const now = new Date();
  const slaDueAt = new Date(now.getTime() + Math.max(1, task.slaHours) * 60 * 60 * 1000);
  const periodLabel = now.toISOString().slice(0, 10);

  const sr = await ServiceRequestModel.create({
    firmId: task.firmId,
    clientCompanyId: task.clientCompanyId,
    serviceId: task.serviceId,
    subscriptionId: null,
    requestedDomain: task.serviceDomain,
    title: `[Auto ${task.cadence.toUpperCase()}] ${task.taskName} (${periodLabel})`,
    description: `Automated recurring operational task triggered via Operations Automation (${task.cadence}).`,
    processingStatus: 'DOCUMENT_PENDING',
    slaDueAt,
    statusHistory: [{
      from: 'NEW',
      to: 'DOCUMENT_PENDING',
      by: triggeredBy,
      byRole: 'system',
      byName: 'Operations Automation',
      reason: `Recurring ${task.cadence} schedule executed`,
      at: now,
    }],
    requestMetadata: {
      automatedScheduleId: String(task._id),
      cadence: task.cadence,
      triggeredBy,
    },
    createdBy: triggeredBy,
  });

  const srId = String(sr._id);
  task.lastRunAt = now;
  task.nextRunAt = computeNextRunDate(now, task.cadence);
  task.executionHistory.unshift({
    runId: randomUUID(),
    executedAt: now,
    triggeredBy,
    serviceRequestId: srId,
    status: 'completed',
    notes: `Created recurring service request ${srId} with SLA due ${slaDueAt.toISOString()}`,
  });
  if (task.executionHistory.length > 25) {
    task.executionHistory = task.executionHistory.slice(0, 25);
  }
  await task.save();

  return { task, createdServiceRequestId: srId };
}

export async function runDueRecurringTasksForFirm(
  firmId: string,
  triggeredBy = 'system_scheduler',
): Promise<{ executedCount: number; createdServiceRequestIds: string[] }> {
  const now = new Date();
  const dueTasks = await RecurringTaskModel.find({
    firmId,
    status: 'active',
    nextRunAt: { $lte: now },
  }).lean();

  const createdServiceRequestIds: string[] = [];
  for (const t of dueTasks) {
    const res = await executeRecurringTask(firmId, String(t._id), triggeredBy);
    createdServiceRequestIds.push(res.createdServiceRequestId);
  }

  return {
    executedCount: createdServiceRequestIds.length,
    createdServiceRequestIds,
  };
}