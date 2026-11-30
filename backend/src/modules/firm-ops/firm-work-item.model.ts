import mongoose, { Schema, Document } from 'mongoose';

export type ServiceDepartmentCode =
  | 'ACCOUNTING'
  | 'TAX_PREPARATION'
  | 'GST_COMPLIANCE'
  | 'PAYROLL_HR'
  | 'INSURANCE_CLAIMS'
  | 'RECRUITMENT'
  | 'CUSTOMER_SUPPORT'
  | 'VENDOR_MANAGEMENT'
  | 'FINANCIAL_ADVISORY'
  | 'CLIENT_MANAGEMENT';

export interface IFirmWorkItem extends Document {
  firmId: string;
  clientCompanyId?: string;
  vendorId?: string;
  assignedEmployeeId?: string;
  department: ServiceDepartmentCode;
  title: string;
  description: string;
  status: 'NEW' | 'AI_PROCESSING' | 'WAITING_FOR_INPUT' | 'PENDING_APPROVAL' | 'APPROVED' | 'COMPLETED' | 'REJECTED' | 'FAILED';
  priority: 'low' | 'medium' | 'high' | 'critical';
  amountPaise: number;
  requiresHumanApproval: boolean;
  externalActionBlocked: boolean;
  aiWorkflowRunId?: string;
  aiSummary?: string;
  deliverableUrl?: string;
  approvedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const FirmWorkItemSchema = new Schema<IFirmWorkItem>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, index: true },
    vendorId: { type: String, index: true },
    assignedEmployeeId: { type: String, index: true },
    department: {
      type: String,
      required: true,
      enum: [
        'ACCOUNTING',
        'TAX_PREPARATION',
        'GST_COMPLIANCE',
        'PAYROLL_HR',
        'INSURANCE_CLAIMS',
        'RECRUITMENT',
        'CUSTOMER_SUPPORT',
        'VENDOR_MANAGEMENT',
        'FINANCIAL_ADVISORY',
        'CLIENT_MANAGEMENT',
      ],
      index: true,
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    status: {
      type: String,
      enum: ['NEW', 'AI_PROCESSING', 'WAITING_FOR_INPUT', 'PENDING_APPROVAL', 'APPROVED', 'COMPLETED', 'REJECTED', 'FAILED'],
      default: 'NEW',
      index: true,
    },
    priority: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
    amountPaise: { type: Number, default: 0, min: 0 },
    requiresHumanApproval: { type: Boolean, default: true },
    externalActionBlocked: { type: Boolean, default: true },
    aiWorkflowRunId: { type: String },
    aiSummary: { type: String },
    deliverableUrl: { type: String },
    approvedBy: { type: String },
  },
  { timestamps: true }
);

FirmWorkItemSchema.index({ firmId: 1, department: 1, status: 1 });

export const FirmWorkItemModel =
  mongoose.models.FirmWorkItem || mongoose.model<IFirmWorkItem>('FirmWorkItem', FirmWorkItemSchema);