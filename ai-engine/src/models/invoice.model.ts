import mongoose, { Schema } from 'mongoose';
import type { ExtractedInvoice, VerificationResult, ComplianceResult, LineItem } from '../schemas/invoice.schema.js';

/**
 * Invoice document owned by the AI Engine's own MongoDB database.
 * The engine is fully independent: file bytes are stored inline (base64)
 * so tools can re-parse them without touching the backend.
 */

export type InvoiceStatus =
  | 'created'
  | 'processing'
  | 'extracted'
  | 'valid'
  | 'invalid'
  | 'duplicate'
  | 'needs_review'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'excluded'
  | 'archived'
  | 'failed';

export interface IInvoice extends mongoose.Document {
  companyId: string;
  externalRef?: string;
  invoiceNumber: string | null;
  vendorName: string | null;
  vendorGstin: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  subtotal: number | null;
  taxableAmount: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  totalTax: number | null;
  grandTotal: number | null;
  currency: string | null;
  lineItems: LineItem[];
  file: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    checksum: string;
    contentBase64?: string;
  };
  extraction?: ExtractedInvoice & { extractedAt: string };
  verification?: VerificationResult & { verifiedAt: string };
  compliance?: ComplianceResult & { checkedAt: string };
  status: InvoiceStatus;
  workflowExecutionIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

const lineItemSchemaDef = new Schema(
  {
    description: { type: String, default: null },
    quantity: { type: Number, default: null },
    unitPrice: { type: Number, default: null },
    amount: { type: Number, default: null },
  },
  { _id: false },
);

const invoiceSchema = new Schema<IInvoice>(
  {
    companyId: { type: String, required: true, index: true },
    externalRef: { type: String, index: true },
    invoiceNumber: { type: String, default: null },
    vendorName: { type: String, default: null },
    vendorGstin: { type: String, default: null },
    invoiceDate: { type: String, default: null },
    dueDate: { type: String, default: null },
    subtotal: { type: Number, default: null },
    taxableAmount: { type: Number, default: null },
    cgst: { type: Number, default: null },
    sgst: { type: Number, default: null },
    igst: { type: Number, default: null },
    totalTax: { type: Number, default: null },
    grandTotal: { type: Number, default: null },
    currency: { type: String, default: null },
    lineItems: { type: [lineItemSchemaDef], default: [] },
    file: {
      fileName: { type: String, required: true },
      mimeType: { type: String, required: true },
      sizeBytes: { type: Number, default: 0 },
      checksum: { type: String, index: true },
      contentBase64: { type: String },
    },
    extraction: { type: Schema.Types.Mixed, default: null },
    verification: { type: Schema.Types.Mixed, default: null },
    compliance: { type: Schema.Types.Mixed, default: null },
    status: {
      type: String,
      enum: [
        'created',
        'processing',
        'extracted',
        'valid',
        'invalid',
        'duplicate',
        'needs_review',
        'pending_approval',
        'approved',
        'rejected',
        'excluded',
        'archived',
        'failed',
      ],
      default: 'created',
      index: true,
    },
    workflowExecutionIds: { type: [String], default: [] },
  },
  { timestamps: true, versionKey: false },
);

invoiceSchema.index({ companyId: 1, invoiceNumber: 1, vendorName: 1 });

export const InvoiceModel =
  (mongoose.models.Invoice as mongoose.Model<IInvoice>) ||
  mongoose.model<IInvoice>('Invoice', invoiceSchema);
