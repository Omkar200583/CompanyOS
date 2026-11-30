import mongoose, { Schema } from 'mongoose';
import type { IServiceExecution, ServiceType } from './types.js';

/**
 * Persistent record of one A2 service-workflow execution.
 * Unlike the generic WorkflowExecution record (status/interrupt/result), this
 * document stores the FULL step-by-step execution: per-step outcomes, human
 * decision records, deliverables, verification results and errors. It is the
 * source of truth for step progress and the mechanism that makes long,
 * interrupted workflows resumable (completed steps are skipped on re-entry).
 */

const stepOutcomeSchema = new Schema(
  {
    stepId: { type: String, required: true },
    label: { type: String, required: true },
    agent: { type: String, required: true },
    status: {
      type: String,
      enum: ['completed', 'awaiting_decision', 'skipped', 'rejected', 'failed'],
      required: true,
    },
    summary: { type: String, default: '' },
    output: { type: Schema.Types.Mixed, default: {} },
    artifacts: { type: [Schema.Types.Mixed], default: [] },
    warnings: { type: [String], default: [] },
    startedAt: { type: String, required: true },
    completedAt: { type: String, default: null },
    durationMs: { type: Number, default: null },
  },
  { _id: false },
);

const decisionSchema = new Schema(
  {
    decisionId: { type: String, required: true },
    stepId: { type: String, required: true },
    code: { type: String, enum: ['approval', 'clarification'], required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    items: { type: [Schema.Types.Mixed], default: [] },
    requestedAt: { type: String, required: true },
    action: { type: String, enum: ['approve', 'reject', 'provide', 'skip', null], default: null },
    decidedBy: { type: String, default: null },
    comment: { type: String, default: null, maxlength: 2000 },
    data: { type: Schema.Types.Mixed, default: null },
    decidedAt: { type: String, default: null },
  },
  { _id: false },
);

const deliverableSchema = new Schema(
  {
    deliverableId: { type: String, required: true },
    kind: { type: String, required: true },
    name: { type: String, required: true },
    contentType: { type: String, enum: ['application/json', 'text/csv'], required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    auditHash: { type: String, required: true },
    generatedAt: { type: String, required: true },
  },
  { _id: false },
);

const serviceExecutionSchema = new Schema<IServiceExecution>(
  {
    executionId: { type: String, required: true, unique: true, index: true },
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, default: null, index: true },
    userId: { type: String, required: true },
    serviceRequestId: { type: String, default: null, index: true },
    serviceType: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'awaiting_decision', 'verification_failed', 'completed', 'failed', 'timeout'],
      default: 'queued',
      index: true,
    },
    plan: { type: Schema.Types.Mixed, default: [] },
    steps: { type: [stepOutcomeSchema], default: [] },
    decisions: { type: [decisionSchema], default: [] },
    deliverables: { type: [deliverableSchema], default: [] },
    verification: { type: Schema.Types.Mixed, default: null },
    errors: { type: Schema.Types.Mixed, default: [] },
    result: { type: Schema.Types.Mixed, default: null },
    retryCount: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

serviceExecutionSchema.index({ firmId: 1, serviceType: 1, createdAt: -1 });
serviceExecutionSchema.index({ firmId: 1, status: 1 });

export const ServiceExecutionModel =
  (mongoose.models.ServiceExecution as mongoose.Model<IServiceExecution>) ||
  mongoose.model<IServiceExecution>('ServiceExecution', serviceExecutionSchema);

export type ServiceTypeModel = ServiceType;
