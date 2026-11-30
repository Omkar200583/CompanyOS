import mongoose, { Schema } from 'mongoose';

export type BillingCycle = 'monthly' | 'quarterly' | 'annual';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled' | 'paused';

export interface IClientSubscription extends mongoose.Document {
  firmId: string;
  clientCompanyId: string;
  serviceId: string;
  subscriptionPlan: string;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  usageQuotas: {
    monthlyRequestsLimit: number;
    monthlyRequestsUsed: number;
    monthlyDocumentsLimit: number;
    monthlyDocumentsUsed: number;
  };
  paymentGatewayCustomerId: string | null;
  externalSubscriptionId: string | null;
  renewalDate: Date;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const clientSubscriptionSchema = new Schema<IClientSubscription>(
  {
    firmId: { type: String, required: true, index: true },
    clientCompanyId: { type: String, required: true, index: true },
    serviceId: { type: String, required: true, index: true },
    subscriptionPlan: { type: String, required: true, trim: true, default: 'growth' },
    billingCycle: { type: String, enum: ['monthly', 'quarterly', 'annual'], default: 'monthly' },
    status: {
      type: String,
      enum: ['trialing', 'active', 'past_due', 'cancelled', 'paused'],
      default: 'active',
      index: true,
    },
    usageQuotas: {
      monthlyRequestsLimit: { type: Number, default: 50 },
      monthlyRequestsUsed: { type: Number, default: 0 },
      monthlyDocumentsLimit: { type: Number, default: 500 },
      monthlyDocumentsUsed: { type: Number, default: 0 },
    },
    paymentGatewayCustomerId: { type: String, default: null },
    externalSubscriptionId: { type: String, default: null },
    renewalDate: { type: Date, required: true },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, versionKey: false },
);

clientSubscriptionSchema.index({ firmId: 1, clientCompanyId: 1, serviceId: 1 });

export const ClientSubscriptionModel =
  (mongoose.models.ClientSubscription as mongoose.Model<IClientSubscription>) ||
  mongoose.model<IClientSubscription>('ClientSubscription', clientSubscriptionSchema);
