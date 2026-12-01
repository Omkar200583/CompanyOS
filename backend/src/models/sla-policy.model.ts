import mongoose, { Schema } from 'mongoose';
import type { ServiceDomain } from './service-catalog.model.js';

export interface ISlaPolicy extends mongoose.Document {
  firmId: string;
  serviceDomain: ServiceDomain | 'ALL';
  policyName: string;
  targetTurnaroundHours: number;
  warningThresholdHours: number;
  escalationLevel: number;
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const slaPolicySchema = new Schema<ISlaPolicy>(
  {
    firmId: { type: String, required: true, index: true },
    serviceDomain: {
      type: String,
      enum: [
        'ALL',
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
      default: 'ALL',
      index: true,
    },
    policyName: { type: String, required: true, trim: true, maxlength: 160 },
    targetTurnaroundHours: { type: Number, required: true, min: 1, max: 2160, default: 24 },
    warningThresholdHours: { type: Number, required: true, min: 1, max: 720, default: 4 },
    escalationLevel: { type: Number, required: true, min: 1, max: 5, default: 1 },
    active: { type: Boolean, default: true, index: true },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

slaPolicySchema.index({ firmId: 1, serviceDomain: 1 });

export const SlaPolicyModel =
  (mongoose.models.SlaPolicy as mongoose.Model<ISlaPolicy>) ||
  mongoose.model<ISlaPolicy>('SlaPolicy', slaPolicySchema);
