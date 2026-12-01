import mongoose, { Schema } from 'mongoose';

export type ServiceDomain =
  | 'ACCOUNTING'
  | 'TAX_GST'
  | 'LEGAL_DOCUMENTS'
  | 'PAYROLL'
  | 'INSURANCE'
  | 'RECRUITMENT'
  | 'COMPLIANCE'
  | 'CUSTOMER_SUPPORT'
  | 'CLIENT_SUCCESS'
  | 'INVOICE_PROCESSING'
  | 'FINANCIAL_REPORTING';

export type PricingTier = 'starter' | 'growth' | 'enterprise' | 'custom';

export interface IServiceCatalog extends mongoose.Document {
  name: string;
  slug: string;
  description: string;
  serviceDomain: ServiceDomain;
  requiredDocumentTypes: string[];
  slaHours: number;
  pricingTier: PricingTier;
  monthlyPricePaise: number;
  annualPricePaise: number;
  active: boolean;
  assignedWorkflowGraph: string;
  configMetadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const serviceCatalogSchema = new Schema<IServiceCatalog>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    serviceDomain: {
      type: String,
      enum: [
        'ACCOUNTING',
        'TAX_GST',
        'LEGAL_DOCUMENTS',
        'PAYROLL',
        'INSURANCE',
        'RECRUITMENT',
        'COMPLIANCE',
        'CUSTOMER_SUPPORT',
        'CLIENT_SUCCESS',
        'INVOICE_PROCESSING',
        'FINANCIAL_REPORTING',
      ],
      required: true,
      index: true,
    },
    requiredDocumentTypes: { type: [String], default: [] },
    slaHours: { type: Number, required: true, min: 1, default: 24 },
    pricingTier: { type: String, enum: ['starter', 'growth', 'enterprise', 'custom'], default: 'growth' },
    monthlyPricePaise: { type: Number, required: true, min: 0, default: 0 },
    annualPricePaise: { type: Number, required: true, min: 0, default: 0 },
    active: { type: Boolean, default: true, index: true },
    assignedWorkflowGraph: { type: String, required: true, default: 'companyos_default' },
    configMetadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false },
);

export const ServiceCatalogModel =
  (mongoose.models.ServiceCatalog as mongoose.Model<IServiceCatalog>) ||
  mongoose.model<IServiceCatalog>('ServiceCatalog', serviceCatalogSchema);
