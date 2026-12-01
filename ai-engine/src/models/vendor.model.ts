import mongoose, { Schema } from 'mongoose';

export interface IVendor extends mongoose.Document {
  companyId: string;
  name: string;
  /** Lower-cased trimmed name used for deterministic lookups. */
  nameKey: string;
  gstin: string | null;
  invoiceCount: number;
  totalBilledPaise: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

const vendorSchema = new Schema<IVendor>(
  {
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    nameKey: { type: String, required: true },
    gstin: { type: String, default: null },
    invoiceCount: { type: Number, default: 0 },
    totalBilledPaise: { type: Number, default: 0 },
    firstSeenAt: { type: Date, default: () => new Date() },
    lastSeenAt: { type: Date, default: () => new Date() },
  },
  { timestamps: true, versionKey: false },
);

vendorSchema.index({ companyId: 1, nameKey: 1 }, { unique: true });

export const VendorModel =
  (mongoose.models.Vendor as mongoose.Model<IVendor>) ||
  mongoose.model<IVendor>('Vendor', vendorSchema);
