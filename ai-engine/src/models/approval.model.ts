import mongoose, { Schema } from 'mongoose';

/**
 * Human approval request created by the Approval Agent.
 * INVARIANT: approvals are only ever decided by an authorized human user;
 * no code path in this service auto-approves or initiates payments.
 */

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface IApproval extends mongoose.Document {
  approvalId: string;
  companyId: string;
  invoiceId: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  amountPaise: number;
  currency: string | null;
  reason: string;
  assignedRole: 'manager' | 'admin';
  requestedBy: string;
  workflowExecutionId: string | null;
  status: ApprovalStatus;
  decidedBy: string | null;
  decisionComment: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const approvalSchema = new Schema<IApproval>(
  {
    approvalId: { type: String, required: true, unique: true, index: true },
    companyId: { type: String, required: true, index: true },
    invoiceId: { type: String, required: true, index: true },
    invoiceNumber: { type: String, default: null },
    vendorName: { type: String, default: null },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: null },
    reason: { type: String, required: true },
    assignedRole: { type: String, enum: ['manager', 'admin'], default: 'manager' },
    requestedBy: { type: String, required: true },
    workflowExecutionId: { type: String, default: null, index: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
    decidedBy: { type: String, default: null },
    decisionComment: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

export const ApprovalModel =
  (mongoose.models.Approval as mongoose.Model<IApproval>) ||
  mongoose.model<IApproval>('Approval', approvalSchema);
