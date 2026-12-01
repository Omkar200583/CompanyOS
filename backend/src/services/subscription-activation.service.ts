import mongoose from 'mongoose';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';
import { ClientSubscriptionModel } from '../models/client-subscription.model.js';
import { SubscriptionBillingLedgerModel } from '../models/subscription-billing-ledger.model.js';
import { FirmPaymentEventModel } from '../modules/firm-ops/firm-payment-event.model.js';
import { createSubscriptionLedgerEntry } from './billing-ledger.service.js';
import { NotFoundError } from '../utils/errors.js';

/**
 * Subscription purchase lifecycle — the missing half of the checkout flow.
 *
 * Before this service existed the checkout flow verified payments and marked
 * billing-ledger invoices paid, but NOTHING ever created or activated the
 * ClientSubscription the customer believed they had bought. The customer then
 * hit `POST /service-requests` and received
 *   403 "An active subscription for this service is required before creating a
 *        service request"
 * even though their payment was verified — the exact bug reported from the
 * customer portal.
 *
 * This service completes the lifecycle:
 *   verified payment → active subscription (+ paid initial invoice)
 *
 * Security rules (never bypassed):
 *   - activation binds to the service/catalog pair the ORDER was created for
 *     (server-side notes), never to a client-supplied service id;
 *   - tenant scope (firmId + clientCompanyId) always comes from the
 *     authenticated user / order context, never from raw client input;
 *   - idempotent per provider payment id — a replayed verify or webhook never
 *     double-activates or double-extends a subscription;
 *   - a NEW purchase (different payment id) for the same service EXTENDS the
 *     existing subscription's renewal date by the paid cycle.
 */

export type PurchaseBillingCycle = 'monthly' | 'annual';

interface IServiceForPricing {
  name?: string;
  monthlyPricePaise?: number;
  setupPricePaise?: number;
}

/**
 * Server-side price for a catalog service purchase. Mirrors the frontend
 * checkout panel exactly (annual = 12 months at 10% off) so the order created
 * by the backend always matches the price the customer saw. The catalog is
 * the single source of truth — a tampered client amount can never buy a
 * subscription for less than its price.
 */
export function expectedServicePricePaise(
  service: IServiceForPricing,
  billingCycle: PurchaseBillingCycle,
): number {
  const monthly = Math.max(0, Math.round(Number(service.monthlyPricePaise) || 0));
  const setup = Math.max(0, Math.round(Number((service as { setupPricePaise?: number }).setupPricePaise) || 0));
  const base = billingCycle === 'annual' ? Math.round(monthly * 12 * 0.9) : monthly;
  return base + setup;
}

/**
 * Atomically claim the activation for one provider payment id. Returns true
 * exactly once per payment id (unique eventKey index), making activation
 * idempotent across verify + webhook replays and retries.
 */
async function claimActivationOnce(firmId: string, paymentId: string): Promise<boolean> {
  const claimed = await FirmPaymentEventModel.updateOne(
    { eventKey: `subactivate:${paymentId}` },
    {
      $setOnInsert: {
        firmId,
        eventKey: `subactivate:${paymentId}`,
        eventType: 'subscription.activation',
        orderId: null,
        paymentId,
        amountPaise: 0,
        status: 'VERIFIED',
        verifiedByWebhook: false,
      },
    },
    { upsert: true },
  );
  // upsertedCount === 1 → this call created the marker (first activation);
  // 0 → the activation for this payment already happened.
  return (claimed.upsertedCount ?? 0) > 0;
}

export async function activateSubscriptionForPurchase(params: {
  firmId: string;
  clientCompanyId: string;
  serviceId: string;
  billingCycle: PurchaseBillingCycle;
  paymentId: string;
  actorId: string;
  actorEmail?: string;
  actorRole?: string;
}): Promise<{ subscription: mongoose.Document & Record<string, any>; created: boolean }> {
  const service = await ServiceCatalogModel.findById(params.serviceId).lean();
  if (!service || !service.active) {
    throw new NotFoundError('Service catalog entry not found or inactive');
  }

  const firstActivation = await claimActivationOnce(params.firmId, params.paymentId);
  if (!firstActivation) {
    // Already activated by this payment (verify retry / webhook replay):
    // return the existing subscription, never double-credit.
    const existing = await ClientSubscriptionModel.findOne({
      firmId: params.firmId,
      clientCompanyId: params.clientCompanyId,
      serviceId: String(service._id),
      status: { $in: ['active', 'trialing'] },
    });
    if (existing) return { subscription: existing as never, created: false };
  }

  const now = new Date();
  const cycleDays = params.billingCycle === 'annual' ? 365 : 30;

  const existing = await ClientSubscriptionModel.findOne({
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    serviceId: String(service._id),
    status: { $in: ['active', 'trialing'] },
  });

  if (existing) {
    // A repeat purchase of an already-active plan extends the renewal date by
    // the paid cycle (from today, or from the current renewal date when it is
    // still in the future — early renewal never loses paid time).
    const from = existing.renewalDate && existing.renewalDate > now ? existing.renewalDate : now;
    existing.renewalDate = new Date(from.getTime() + cycleDays * 24 * 60 * 60 * 1000);
    existing.status = 'active';
    await existing.save();
    return { subscription: existing as never, created: false };
  }

  const subscription = await ClientSubscriptionModel.create({
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    serviceId: String(service._id),
    subscriptionPlan: service.pricingTier,
    billingCycle: params.billingCycle,
    status: 'active',
    usageQuotas: {
      monthlyRequestsLimit: 50,
      monthlyRequestsUsed: 0,
      monthlyDocumentsLimit: 500,
      monthlyDocumentsUsed: 0,
    },
    renewalDate: new Date(now.getTime() + cycleDays * 24 * 60 * 60 * 1000),
    createdBy: params.actorId,
  });

  // The purchase invoice: created already settled (paid via the verified
  // provider payment), so reconciliation stays consistent.
  const ledger = await createSubscriptionLedgerEntry({
    firmId: params.firmId,
    clientCompanyId: params.clientCompanyId,
    subscriptionId: String(subscription._id),
    serviceId: String(service._id),
    serviceName: service.name,
    billingCycle: params.billingCycle,
    billingReason: 'initial_subscription',
    periodStart: now,
    dueDate: now,
    invoiceKeySuffix: 'PAY-' + String(subscription._id).slice(-6),
  });
  await SubscriptionBillingLedgerModel.updateOne(
    { _id: (ledger as unknown as { _id: mongoose.Types.ObjectId })._id, firmId: params.firmId },
    { $set: { status: 'paid', paidAt: now, providerPaymentId: params.paymentId } },
  );

  return { subscription: subscription as never, created: true };
}
