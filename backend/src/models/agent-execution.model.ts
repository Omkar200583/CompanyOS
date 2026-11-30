import mongoose, { Schema } from 'mongoose';

export type ExecutionStatus = 'queued' | 'running' | 'waiting_for_input' | 'completed' | 'failed' | 'timeout';

export interface IAgentExecution extends mongoose.Document {
  executionId: string; // AI Engine execution id
  companyId: string;
  submittedBy: string;
  workflowType: string;
  status: ExecutionStatus;
  invoiceIds: string[];
  interrupt: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  history: Array<Record<string, unknown>>;
  /** Number of times this execution was retried after a failure. */
  retryCount: number;
  /** Provider failure reason when status is failed/timeout. */
  failureReason: string | null;
  /** Timestamps used to derive processing duration. */
  startedAt: Date | null;
  completedAt: Date | null;
  lastSyncedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const executionSchema = new Schema<IAgentExecution>(
  {
    executionId: { type: String, required: true, index: true },
    companyId: { type: String, required: true, index: true },
    submittedBy: { type: String, required: true },
    workflowType: { type: String, required: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'waiting_for_input', 'completed', 'failed', 'timeout'],
      default: 'queued',
      index: true,
    },
    invoiceIds: { type: [String], default: [] },
    interrupt: { type: Schema.Types.Mixed, default: null },
    result: { type: Schema.Types.Mixed, default: null },
    error: { type: Schema.Types.Mixed, default: null },
    history: { type: Schema.Types.Mixed, default: () => [] as Array<Record<string, unknown>> },
    retryCount: { type: Number, default: 0, min: 0 },
    failureReason: { type: String, default: null, maxlength: 1000 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

executionSchema.index({ companyId: 1, executionId: 1 }, { unique: true });

export const AgentExecutionModel =
  (mongoose.models.AgentExecution as mongoose.Model<IAgentExecution>) ||
  mongoose.model<IAgentExecution>('AgentExecution', executionSchema);
