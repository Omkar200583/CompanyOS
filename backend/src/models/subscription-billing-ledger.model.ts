import mongoose, { Schema, type Document } from 'mongoose';

export type BillingLedgerStatus = 'issued' | 'paid' | 'overdue' | 'void';

export interface ISubscriptionBillingLedger extends Document {
  ledgerId: string;
  firmId: string;
  clientCompanyId: string;
  subscriptionId: string;
  serviceId: string;
  serviceName: string;
  invoiceNumber: string;
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  amountRupees: number;
  gstRatePercent: number;
  gstAmountRupees: number;
  totalAmountRupees: number;
  status: BillingLedgerStatus;
  billingReason: 'initial_subscription' | 'renewal_reminder' | 'manual_adjustment';
  periodStart: Date;
  periodEnd: Date;
  dueDate: Date;
  paidAt: Date | null;
  /** Provider (Razorpay) payment id recorded only after server-side signature verification. */
  providerPaymentId: string | null;
  auditHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionBillingLedgerSchema = new Schema<ISubscriptionBillingLedger>(
  {
    ledgerId: { type: String, required: true, unique: true, index: true },
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    subscriptionId: { type: String, required: true, index: true },
    serviceId: { type: String, required: true },
    serviceName: { type: String, required: true },
    invoiceNumber: { type: String, required: true, unique: true },
    billingCycle: { type: String, enum: ['monthly', 'quarterly', 'annual'], required: true },
    amountRupees: { type: Number, required: true, min: 0 },
    gstRatePercent: { type: Number, required: true, default: 18 },
    gstAmountRupees: { type: Number, required: true, min: 0 },
    totalAmountRupees: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['issued', 'paid', 'overdue', 'void'],
      default: 'issued',
      index: true,
    },
    billingReason: {
      type: String,
      enum: ['initial_subscription', 'renewal_reminder', 'manual_adjustment'],
      default: 'initial_subscription',
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    dueDate: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    providerPaymentId: { type: String, default: null, index: true },
    auditHash: { type: String, required: true },
  },
  { timestamps: true },
);

SubscriptionBillingLedgerSchema.index({ firmId: 1, clientCompanyId: 1, createdAt: -1 });

export const SubscriptionBillingLedgerModel =
  mongoose.models.SubscriptionBillingLedger ||
  mongoose.model<ISubscriptionBillingLedger>('SubscriptionBillingLedger', SubscriptionBillingLedgerSchema);
