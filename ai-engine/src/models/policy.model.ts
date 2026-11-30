import mongoose, { Schema } from 'mongoose';

/**
 * Company policy configuration consumed by the Compliance Agent.
 * The engine only SCREENS invoices against these rules — it never issues
 * legal or tax certifications and never auto-approves anything.
 */

export interface IPolicyRules {
  /** Invoices with grand total above this (paise) require human manager approval. */
  approvalThresholdPaise: number;
  /** Optional monthly budget (paise) used by the Finance Agent for budget comparison. */
  monthlyBudgetPaise: number | null;
  /** Fields that must be non-null for an invoice to be compliant. */
  requiredFields: string[];
  /** How far back (days) a duplicate match is searched. */
  duplicateWindowDays: number;
  /** Invoices older than this many days raise a warning. */
  maxInvoiceAgeDays: number;
  /** Vendor name keys that are blocked entirely. */
  blockedVendors: string[];
  currency: string;
}

export interface IPolicy extends mongoose.Document {
  companyId: string;
  name: string;
  version: number;
  active: boolean;
  rules: IPolicyRules;
  createdAt: Date;
  updatedAt: Date;
}

const rulesSchema = new Schema<IPolicyRules>(
  {
    approvalThresholdPaise: { type: Number, required: true, min: 0 },
    monthlyBudgetPaise: { type: Number, default: null },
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
  },
  { timestamps: true, versionKey: false },
);

policySchema.index({ companyId: 1, active: 1 });

export const PolicyModel =
  (mongoose.models.Policy as mongoose.Model<IPolicy>) ||
  mongoose.model<IPolicy>('Policy', policySchema);

export const DEFAULT_TEST_RULES: IPolicyRules = {
  approvalThresholdPaise: 5_000_000, // ₹50,000
  monthlyBudgetPaise: 20_000_000, // ₹200,000
  requiredFields: ['invoiceNumber', 'vendorName', 'invoiceDate', 'grandTotal'],
  duplicateWindowDays: 365,
  maxInvoiceAgeDays: 180,
  blockedVendors: [],
  currency: 'INR',
};
