import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { bootstrapCompany } from './helpers.js';
import { ClientSubscriptionModel } from '../src/models/client-subscription.model.js';
import { SubscriptionBillingLedgerModel } from '../src/models/subscription-billing-ledger.model.js';
import { FirmPaymentEventModel } from '../src/modules/firm-ops/firm-payment-event.model.js';
import { activateSubscriptionForPurchase, expectedServicePricePaise } from '../src/services/subscription-activation.service.js';

/**
 * Regression tests for the reported customer-portal bug:
 *   "POST /api/v1/service-requests 403 (Forbidden)" for CLIENT_ADMIN while the
 *   service catalog loads fine.
 *
 * Root cause (fixed): the checkout lifecycle verified payments but never
 * created/activated the ClientSubscription, and the new customer app offered
 * no direct plan activation — so the client had no active subscription and
 * POST /service-requests correctly (by design) returned 403.
 *
 * The fix completes the lifecycle:
 *   1. POST /subscriptions is idempotent (repeat subscribe keeps one plan + one invoice);
 *   2. a verified Razorpay purchase activates the plan server-side
 *      (activateSubscriptionForPurchase), idempotent per payment id;
 *   3. order creation prices service purchases from the catalog server-side
 *      (tampered client amounts are rejected before provider config matters);
 *   4. the customer app can activate a plan directly (billed by invoice),
 *      so requests work even before a payment gateway is configured.
 */

const PW = 'ClientPass!123';

describe('Subscription lifecycle: the customer-portal 403 fix', () => {
  it('reproduces then resolves the reported flow: register → catalog loads → 403 → activate plan → request created', async () => {
    const firm = await bootstrapCompany('sublife');

    // 1) Public self-registration (the exact signup the portal uses): creates
    //    the client org under the firm plus its CLIENT_ADMIN, and signs in.
    const reg = await request(firm.app).post('/api/v1/clients/register').send({
      name: 'Omkar Client',
      email: 'omkar@acmeretail.test',
      password: PW,
      businessName: 'Acme Retail Pvt Ltd',
      firmId: firm.companyId,
    });
    expect(reg.status).toBe(201);
    const token = reg.body.token as string;
    expect(reg.body.user.role).toBe('CLIENT_ADMIN');

    // 2) Catalog loads (ungated GET — matches the reported symptom).
    const catalog = await request(firm.app).get('/api/services/catalog').set('Authorization', `Bearer ${token}`);
    expect(catalog.status).toBe(200);
    const svc = catalog.body.services.find((s: any) => Number(s.monthlyPricePaise) > 0);
    expect(svc).toBeDefined();

    // 3) THE REPORTED BUG: creating a service request without an active
    //    subscription is rejected with 403 (by design). The regression:
    //    the customer must be able to GET an active plan in the same portal.
    const denied = await request(firm.app)
      .post('/api/v1/service-requests')
      .set('Authorization', `Bearer ${token}`)
      .send({ serviceId: svc.id, title: 'Monthly bookkeeping — March' });
    expect(denied.status).toBe(403);
    expect(String(denied.body?.error?.message || '')).toMatch(/active subscription/i);

    // 4) Direct plan activation (POST /subscriptions): 201 with an active plan.
    const sub = await request(firm.app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({ serviceId: svc.id, billingCycle: 'monthly' });
    expect(sub.status).toBe(201);
    expect(sub.body.subscription.status).toBe('active');
    const subId = sub.body.subscription.id as string;

    // 5) THE FIX: the same request now succeeds.
    const created = await request(firm.app)
      .post('/api/v1/service-requests')
      .set('Authorization', `Bearer ${token}`)
      .send({ serviceId: svc.id, title: 'Monthly bookkeeping — March' });
    expect(created.status).toBe(201);
    expect(created.body.serviceRequest.processingStatus).toBeDefined();

    // 6) Idempotent subscribe: repeat clicks keep ONE plan + ONE invoice.
    const again = await request(firm.app)
      .post('/api/v1/subscriptions')
      .set('Authorization', `Bearer ${token}`)
      .send({ serviceId: svc.id, billingCycle: 'monthly' });
    expect(again.status).toBe(200);
    expect(again.body.alreadyActive).toBe(true);
    expect(again.body.subscription.id).toBe(subId);

    const firmId = (await request(firm.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${firm.adminToken}`)).body.user
      ? undefined
      : undefined; // firmId comes from the register response scope below
    void firmId;
    const regFirmId = (reg.body.user as { firmId?: string }).firmId as string;
    const subsForService = await ClientSubscriptionModel.find({
      firmId: regFirmId,
      clientCompanyId: reg.body.user.companyId,
      serviceId: svc.id,
      status: { $in: ['active', 'trialing'] },
    });
    expect(subsForService.length).toBe(1);
    const ledgers = await SubscriptionBillingLedgerModel.find({ subscriptionId: subId });
    expect(ledgers.length).toBe(1);
  });

  it('activates + renews subscriptions from verified purchases, idempotent per payment id', async () => {
    const firm = await bootstrapCompany('subact');
    const reg = await request(firm.app).post('/api/v1/clients/register').send({
      name: 'Ananya Client',
      email: 'ananya@deccan.test',
      password: PW,
      businessName: 'Deccan Precision LLP',
      firmId: firm.companyId,
    });
    expect(reg.status).toBe(201);
    const user = reg.body.user as { id: string; companyId: string; firmId: string };
    const catalog = await request(firm.app).get('/api/services/catalog').set('Authorization', `Bearer ${reg.body.token}`);
    const svc = catalog.body.services.find((s: any) => Number(s.monthlyPricePaise) > 0);

    // Server-side pricing gate: tampered amounts for a catalog service are
    // rejected (400) even when the payment gateway is not configured (503).
    const expected = expectedServicePricePaise(svc, 'monthly');
    const tampered = await request(firm.app)
      .post('/api/v1/payments/order')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ purpose: 'SERVICE_PURCHASE', serviceId: svc.id, billingCycle: 'monthly', amountPaise: 100 });
    expect(tampered.status).toBe(400);
    expect(String(tampered.body?.error?.message || '')).toMatch(/catalog price/i);

    const properlyPriced = await request(firm.app)
      .post('/api/v1/payments/order')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ purpose: 'SERVICE_PURCHASE', serviceId: svc.id, billingCycle: 'monthly', amountPaise: expected });
    // No Razorpay keys in the test environment — proves the price gate ran first.
    expect(properlyPriced.status).toBe(503);
    expect(properlyPriced.body?.error?.code).toBe('PAYMENT_UNCONFIGURED');

    // Direct activation (the same code path POST /payments/verify runs after
    // a signature-verified purchase): creates the active plan + PAID invoice.
    const first = await activateSubscriptionForPurchase({
      firmId: user.firmId,
      clientCompanyId: user.companyId,
      serviceId: svc.id,
      billingCycle: 'monthly',
      paymentId: 'pay_test_001',
      actorId: user.id,
    });
    expect(first.created).toBe(true);
    expect(first.subscription.status).toBe('active');

    const ledger = await SubscriptionBillingLedgerModel.findOne({ subscriptionId: String(first.subscription._id) });
    expect(ledger).toBeTruthy();
    expect(ledger!.status).toBe('paid');

    // Replay (verify retry / webhook replay for the same payment): no second
    // subscription, renewal date unchanged — activation is idempotent.
    const replay = await activateSubscriptionForPurchase({
      firmId: user.firmId,
      clientCompanyId: user.companyId,
      serviceId: svc.id,
      billingCycle: 'monthly',
      paymentId: 'pay_test_001',
      actorId: user.id,
    });
    expect(replay.created).toBe(false);
    expect(String(replay.subscription._id)).toBe(String(first.subscription._id));
    expect(new Date(replay.subscription.renewalDate as Date).getTime()).toBe(
      new Date(first.subscription.renewalDate as Date).getTime(),
    );

    // A NEW purchase (different payment id) extends the renewal by one cycle.
    const renewal = await activateSubscriptionForPurchase({
      firmId: user.firmId,
      clientCompanyId: user.companyId,
      serviceId: svc.id,
      billingCycle: 'monthly',
      paymentId: 'pay_test_002',
      actorId: user.id,
    });
    expect(renewal.created).toBe(false);
    expect(new Date(renewal.subscription.renewalDate as Date).getTime()).toBeGreaterThan(
      new Date(first.subscription.renewalDate as Date).getTime(),
    );

    // Activation markers are kept out of the customer payment history.
    const markers = await FirmPaymentEventModel.find({ eventType: 'subscription.activation' });
    expect(markers.length).toBeGreaterThanOrEqual(1);
    const history = await request(firm.app)
      .get('/api/v1/payments')
      .set('Authorization', `Bearer ${reg.body.token}`);
    expect(history.status).toBe(200);
    for (const p of history.body.payments as Array<{ eventType: string }>) {
      expect(p.eventType).not.toBe('subscription.activation');
    }
  });
});
