import mongoose, { Schema } from 'mongoose';

/**
 * Persistent record of a LangGraph workflow execution.
 * `executionId` doubles as the LangGraph checkpoint thread_id so the graph
 * state can be resumed after an interrupt (human review / approval).
 */

export type ExecutionStatus = 'queued' | 'running' | 'waiting_for_input' | 'completed' | 'failed' | 'timeout';

export interface IExecutionStep {
  node: string;
  agent: string | null;
  at: string;
  summary: string;
  durationMs: number | null;
  toolsUsed: string[];
}

export interface IWorkflowExecution extends mongoose.Document {
  executionId: string;
  threadId: string;
  companyId: string;
  userId: string;
  workflowType: string;
  /** Which graph family runs this execution: the shared CompanyOS graph or a per-service workflow graph. */
  graphKind: 'companyos' | 'service';
  serviceType: string | null;
  status: ExecutionStatus;
  invoiceIds: string[];
  interrupt: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  history: IExecutionStep[];
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const stepSchema = new Schema(
  {
    node: { type: String, required: true },
    agent: { type: String, default: null },
    at: { type: String, required: true },
    summary: { type: String, default: '' },
    durationMs: { type: Number, default: null },
    toolsUsed: { type: [String], default: [] },
  },
  { _id: false },
);

const workflowExecutionSchema = new Schema<IWorkflowExecution>(
  {
    executionId: { type: String, required: true, unique: true, index: true },
    threadId: { type: String, required: true },
    companyId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    workflowType: { type: String, required: true, index: true },
    /** Which graph family runs this execution: the shared CompanyOS graph or a per-service workflow graph. */
    graphKind: { type: String, enum: ['companyos', 'service'], default: 'companyos', index: true },
    serviceType: { type: String, default: null, index: true },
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
    history: { type: [stepSchema], default: [] },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const WorkflowExecutionModel =
  (mongoose.models.WorkflowExecution as mongoose.Model<IWorkflowExecution>) ||
  mongoose.model<IWorkflowExecution>('WorkflowExecution', workflowExecutionSchema);
