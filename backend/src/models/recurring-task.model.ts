import mongoose, { Schema } from 'mongoose';
import type { ServiceDomain } from './service-catalog.model.js';

export type TaskCadence = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual';

export interface TaskRunHistoryEntry {
  runId: string;
  executedAt: Date;
  triggeredBy: string;
  serviceRequestId: string | null;
  status: 'completed' | 'failed';
  notes: string;
}

export interface IRecurringTask extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  serviceId: string;
  serviceDomain: ServiceDomain;
  taskName: string;
  cadence: TaskCadence;
  slaHours: number;
  nextRunAt: Date;
  lastRunAt: Date | null;
  status: 'active' | 'paused';
  executionHistory: TaskRunHistoryEntry[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const historySchema = new Schema<TaskRunHistoryEntry>(
  {
    runId: { type: String, required: true },
    executedAt: { type: Date, default: Date.now },
    triggeredBy: { type: String, required: true },
    serviceRequestId: { type: String, default: null },
    status: { type: String, enum: ['completed', 'failed'], default: 'completed' },
    notes: { type: String, default: '' },
  },
  { _id: false },
);

const recurringTaskSchema = new Schema<IRecurringTask>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    serviceId: { type: String, required: true },
    serviceDomain: {
      type: String,
      enum: [
        'ACCOUNTING',
        'TAX_GST',
        'PAYROLL',
        'INSURANCE',
        'RECRUITMENT',
        'CUSTOMER_SUPPORT',
        'CLIENT_SUCCESS',
        'INVOICE_PROCESSING',
        'FINANCIAL_REPORTING',
      ],
      required: true,
    },
    taskName: { type: String, required: true, trim: true, maxlength: 180 },
    cadence: {
      type: String,
      enum: ['daily', 'weekly', 'monthly', 'quarterly', 'annual'],
      default: 'monthly',
    },
    slaHours: { type: Number, default: 24, min: 1, max: 2160 },
    nextRunAt: { type: Date, required: true, index: true },
    lastRunAt: { type: Date, default: null },
    status: { type: String, enum: ['active', 'paused'], default: 'active', index: true },
    executionHistory: { type: [historySchema], default: [] },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

recurringTaskSchema.index({ firmId: 1, clientCompanyId: 1, status: 1 });

export const RecurringTaskModel =
  (mongoose.models.RecurringTask as mongoose.Model<IRecurringTask>) ||
  mongoose.model<IRecurringTask>('RecurringTask', recurringTaskSchema);