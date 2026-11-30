import mongoose, { Schema } from 'mongoose';

export interface IVendor extends mongoose.Document {
  companyId: string;
  name: string;
  gstin: string | null;
  invoiceCount: number;
  totalBilledRupees: number;
  createdAt: Date;
  updatedAt: Date;
}

const vendorSchema = new Schema<IVendor>(
  {
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    gstin: { type: String, default: null },
    invoiceCount: { type: Number, default: 0 },
    totalBilledRupees: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

vendorSchema.index({ companyId: 1, name: 1 }, { unique: true });

export const VendorModel =
  (mongoose.models.Vendor as mongoose.Model<IVendor>) ||
  mongoose.model<IVendor>('Vendor', vendorSchema);
