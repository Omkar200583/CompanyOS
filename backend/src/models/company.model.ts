import mongoose, { Schema } from 'mongoose';

export type TenantType = 'firm' | 'client';

export interface ICompany extends mongoose.Document {
  name: string;
  /** URL-safe unique identifier used by public self-registration (never exposes other tenants). */
  slug: string;
  gstin: string | null;
  address: string | null;
  currency: string;
  createdBy: string;
  firmId: string | null;
  tenantType: TenantType;
  settings: {
    approvalThresholdRupees: number;
    monthlyBudgetRupees: number | null;
  };
  createdAt: Date;
  updatedAt: Date;
}

/** Lowercase, dash-separated slug from a firm name ("Acme & Co" -> "acme-co"). */
export function slugifyFirmName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'firm';
}

const companySchema = new Schema<ICompany>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, trim: true, lowercase: true, index: true, sparse: true, unique: true },
    gstin: { type: String, default: null },
    address: { type: String, default: null },
    currency: { type: String, default: 'INR' },
    createdBy: { type: String, required: true },
    firmId: { type: String, default: null, index: true },
    tenantType: { type: String, enum: ['firm', 'client'], default: 'firm', index: true },
    settings: {
      approvalThresholdRupees: { type: Number, default: 50000 },
      monthlyBudgetRupees: { type: Number, default: null },
    },
  },
  { timestamps: true, versionKey: false },
);

export const CompanyModel =
  (mongoose.models.Company as mongoose.Model<ICompany>) ||
  mongoose.model<ICompany>('Company', companySchema);
