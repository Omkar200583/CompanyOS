import mongoose, { Schema } from 'mongoose';

export type EscalationCategory =
  | 'SLA_BREACH'
  | 'CHURN_RISK'
  | 'COMPLIANCE_ALERT'
  | 'CLIENT_COMPLAINT'
  | 'EXPERT_BLOCKER';

export type EscalationSeverity = 'medium' | 'high' | 'critical';
export type EscalationStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface IEscalationCase extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  serviceRequestId: string | null;
  category: EscalationCategory;
  severity: EscalationSeverity;
  status: EscalationStatus;
  title: string;
  description: string;
  assignedTo: string | null;
  createdBy: string;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  resolutionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const escalationCaseSchema = new Schema<IEscalationCase>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    serviceRequestId: { type: String, default: null, index: true },
    category: {
      type: String,
      enum: ['SLA_BREACH', 'CHURN_RISK', 'COMPLIANCE_ALERT', 'CLIENT_COMPLAINT', 'EXPERT_BLOCKER'],
      required: true,
      index: true,
    },
    severity: {
      type: String,
      enum: ['medium', 'high', 'critical'],
      default: 'high',
      index: true,
    },
    status: {
      type: String,
      enum: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'],
      default: 'OPEN',
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    assignedTo: { type: String, default: null },
    createdBy: { type: String, required: true },
    resolvedBy: { type: String, default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNotes: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

escalationCaseSchema.index({ firmId: 1, status: 1, createdAt: -1 });

export const EscalationCaseModel =
  (mongoose.models.EscalationCase as mongoose.Model<IEscalationCase>) ||
  mongoose.model<IEscalationCase>('EscalationCase', escalationCaseSchema);