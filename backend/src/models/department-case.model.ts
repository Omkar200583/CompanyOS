import mongoose, { Schema } from 'mongoose';

export type DepartmentKey =
  | 'FINANCE_ACCOUNTING'
  | 'TAX_OPERATIONS'
  | 'LEGAL_COMPLIANCE'
  | 'INSURANCE_CLAIMS'
  | 'RECRUITMENT_HR'
  | 'CUSTOMER_SUPPORT'
  | 'BUSINESS_OPERATIONS';

export type DepartmentCaseStatus =
  | 'INTAKE'
  | 'IN_REVIEW'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'RESOLVED';

export interface IDepartmentCase extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  department: DepartmentKey;
  title: string;
  summary: string;
  status: DepartmentCaseStatus;
  priority: 'low' | 'medium' | 'high' | 'critical';
  amountPaise: number;
  requiresHumanApproval: boolean;
  approvedBy: string | null;
  approvedAt: Date | null;
  resolutionNotes: string | null;
  metadata: Record<string, unknown>;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const departmentCaseSchema = new Schema<IDepartmentCase>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    department: {
      type: String,
      enum: [
        'FINANCE_ACCOUNTING',
        'TAX_OPERATIONS',
        'LEGAL_COMPLIANCE',
        'INSURANCE_CLAIMS',
        'RECRUITMENT_HR',
        'CUSTOMER_SUPPORT',
        'BUSINESS_OPERATIONS',
      ],
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    summary: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['INTAKE', 'IN_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RESOLVED'],
      default: 'INTAKE',
      index: true,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
    },
    amountPaise: { type: Number, default: 0, min: 0 },
    requiresHumanApproval: { type: Boolean, default: false },
    approvedBy: { type: String, default: null },
    approvedAt: { type: Date, default: null },
    resolutionNotes: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

departmentCaseSchema.index({ firmId: 1, department: 1, status: 1 });
departmentCaseSchema.index({ firmId: 1, clientCompanyId: 1, createdAt: -1 });

export const DepartmentCaseModel =
  (mongoose.models.DepartmentCase as mongoose.Model<IDepartmentCase>) ||
  mongoose.model<IDepartmentCase>('DepartmentCase', departmentCaseSchema);