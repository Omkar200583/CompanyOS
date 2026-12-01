import mongoose, { Schema } from 'mongoose';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface IApproval extends mongoose.Document {
  approvalId: string; // AI Engine approval id
  companyId: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  vendorName: string | null;
  amountRupees: number | null;
  currency: string | null;
  reason: string;
  assignedRole: string;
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
    approvalId: { type: String, required: true, index: true },
    companyId: { type: String, required: true, index: true },
    invoiceId: { type: String, default: null, index: true },
    invoiceNumber: { type: String, default: null },
    vendorName: { type: String, default: null },
    amountRupees: { type: Number, default: null },
    currency: { type: String, default: null },
    reason: { type: String, required: true },
    assignedRole: { type: String, default: 'manager' },
    requestedBy: { type: String, default: null },
    workflowExecutionId: { type: String, default: null, index: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
    decidedBy: { type: String, default: null },
    decisionComment: { type: String, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

approvalSchema.index({ companyId: 1, approvalId: 1 }, { unique: true });

export const ApprovalModel =
  (mongoose.models.Approval as mongoose.Model<IApproval>) ||
  mongoose.model<IApproval>('Approval', approvalSchema);
