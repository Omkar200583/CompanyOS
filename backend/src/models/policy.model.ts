import mongoose, { Schema } from 'mongoose';

export interface IPolicy extends mongoose.Document {
  companyId: string;
  name: string;
  version: number;
  active: boolean;
  rules: {
    approvalThresholdRupees: number;
    monthlyBudgetRupees: number | null;
    requiredFields: string[];
    duplicateWindowDays: number;
    maxInvoiceAgeDays: number;
    blockedVendors: string[];
    currency: string;
  };
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const rulesSchema = new Schema(
  {
    approvalThresholdRupees: { type: Number, required: true, min: 0 },
    monthlyBudgetRupees: { type: Number, default: null },
    requiredFields: { type: [String], default: ['invoiceNumber', 'vendorName', 'invoiceDate', 'grandTotal'] },
    duplicateWindowDays: { type: Number, default: 365 },
    maxInvoiceAgeDays: { type: Number, default: 180 },
    blockedVendors: { type: [String], default: [] },
    currency: { type: String, default: 'INR' },
  },
  { _id: false },
);

const policySchema = new Schema<IPolicy>(
  {
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    version: { type: Number, default: 1 },
    active: { type: Boolean, default: true },
    rules: { type: rulesSchema, required: true },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

export const PolicyModel =
  (mongoose.models.Policy as mongoose.Model<IPolicy>) || mongoose.model<IPolicy>('Policy', policySchema);
