import mongoose, { Schema } from 'mongoose';

export type InvoiceStatus =
  | 'uploaded'
  | 'processing'
  | 'extracted'
  | 'verified'
  | 'invalid'
  | 'duplicate'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'excluded'
  | 'failed';

export interface IInvoice extends mongoose.Document {
  companyId: string;
  uploadedBy: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  vendorGstin: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  grandTotal: number | null; // decimal rupees
  currency: string | null;
  status: InvoiceStatus;
  file: {
    originalName: string;
    storedName: string;
    path: string;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
  };
  /** AI Engine invoice document id, once the file has been pushed there. */
  aiEngineInvoiceId: string | null;
  lastExecutionId: string | null;
  aiEngineStatus: string | null;
  extracted: Record<string, unknown> | null;
  verification: Record<string, unknown> | null;
  compliance: Record<string, unknown> | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const invoiceSchema = new Schema<IInvoice>(
  {
    companyId: { type: String, required: true, index: true },
    uploadedBy: { type: String, required: true },
    invoiceNumber: { type: String, default: null },
    vendorName: { type: String, default: null },
    vendorGstin: { type: String, default: null },
    invoiceDate: { type: String, default: null },
    dueDate: { type: String, default: null },
    grandTotal: { type: Number, default: null },
    currency: { type: String, default: null },
    status: {
      type: String,
      enum: [
        'uploaded',
        'processing',
        'extracted',
        'verified',
        'invalid',
        'duplicate',
        'pending_approval',
        'approved',
        'rejected',
        'excluded',
        'failed',
      ],
      default: 'uploaded',
      index: true,
    },
    file: {
      originalName: { type: String, required: true },
      storedName: { type: String, required: true },
      path: { type: String, required: true },
      mimeType: { type: String, required: true },
      sizeBytes: { type: Number, required: true },
      checksum: { type: String, required: true },
    },
    aiEngineInvoiceId: { type: String, default: null },
    lastExecutionId: { type: String, default: null },
    aiEngineStatus: { type: String, default: null },
    extracted: { type: Schema.Types.Mixed, default: null },
    verification: { type: Schema.Types.Mixed, default: null },
    compliance: { type: Schema.Types.Mixed, default: null },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

invoiceSchema.index({ companyId: 1, createdAt: -1 });

export const InvoiceModel =
  (mongoose.models.Invoice as mongoose.Model<IInvoice>) ||
  mongoose.model<IInvoice>('Invoice', invoiceSchema);
