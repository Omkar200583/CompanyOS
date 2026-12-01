import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import { bootstrapCompany } from './helpers.js';
import { ClientSubscriptionModel } from '../src/models/client-subscription.model.js';
import { SubscriptionBillingLedgerModel } from '../src/models/subscription-billing-ledger.model.js';
import { stopRenewalAndSlaScheduler } from '../src/services/scheduler.service.js';

describe('Subscription Billing Ledger & Background Renewal/SLA Scheduler', () => {
  afterEach(() => {
    stopRenewalAndSlaScheduler();
  });

  it('creates billing ledger entries on subscription, generates deduplicated renewal invoices via scheduler, and settles payments', async () => {
    const firmA = await bootstrapCompany('bill-firm-a');

    const onboard = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Apex Precision Works',
        gstin: '27AABCA9012K1Z5',
        adminName: 'Rohan Deshmukh',
        adminEmail: 'rohan@apexprecision.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboard.status).toBe(201);

    const clientLogin = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'rohan@apexprecision.test',
      password: 'ClientPass!123',
    });
    const clientToken = clientLogin.body.token as string;

    const catalog = await request(firmA.app)
      .get('/api/services/catalog')
      .set('Authorization', `Bearer ${clientToken}`);
    const gstSvc = catalog.body.services.find((s: any) => s.serviceDomain === 'GST_COMPLIANCE') || catalog.body.services[0];

    const sub = await request(firmA.app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ serviceId: gstSvc.id, billingCycle: 'monthly' });
    expect(sub.status).toBe(201);

    // 1. Initial subscription creates an issued invoice in billing ledger
    const ledgerInitial = await request(firmA.app)
      .get('/api/billing/ledger')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(ledgerInitial.status).toBe(200);
    expect(ledgerInitial.body.entries.length).toBe(1);
    const initialEntryId = ledgerInitial.body.entries[0]._id as string;
    expect(ledgerInitial.body.entries[0].status).toBe('issued');

    // 2. Set subscription renewalDate within 4 days and run scheduler tick twice (must deduplicate)
    await ClientSubscriptionModel.findByIdAndUpdate(sub.body.subscription.id, {
      renewalDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
    });

    const tick1 = await request(firmA.app)
      .post('/api/scheduler/run-once')
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({ warningMinutes: 120, renewalWindowDays: 7 });
    expect(tick1.status).toBe(200);
    expect(tick1.body.report.renewalLedgerInvoicesCreated).toBe(1);

    const tick2 = await request(firmA.app)
      .post('/api/scheduler/run-once')
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({ warningMinutes: 120, renewalWindowDays: 7 });
    expect(tick2.status).toBe(200);
    expect(tick2.body.report.renewalLedgerInvoicesCreated).toBe(0);

    // 3. Mark initial invoice paid — only with a server-verified Razorpay
    // signature (unsigned "record payment" calls are rejected since A2).
    process.env.RAZORPAY_KEY_SECRET = 'test-razorpay-secret-a2';
    const orderId = `order_${initialEntryId}`;
    const paymentId = `pay_${initialEntryId}`;
    const razorpaySignature = crypto
      .createHmac('sha256', 'test-razorpay-secret-a2')
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const payRes = await request(firmA.app)
      .post(`/api/billing/ledger/${initialEntryId}/pay`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: razorpaySignature });
    expect(payRes.status).toBe(200);
    expect(payRes.body.entry.status).toBe('paid');
    expect(payRes.body.entry.providerPaymentId).toBe(paymentId);
    delete process.env.RAZORPAY_KEY_SECRET;

    const ledgerFinal = await request(firmA.app)
      .get('/api/billing/ledger')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(ledgerFinal.status).toBe(200);
    expect(ledgerFinal.body.entries.length).toBe(2);
    expect(ledgerFinal.body.summary.paidCount).toBe(1);
    expect(ledgerFinal.body.summary.outstandingCount).toBe(1);

    const remainingIssuedId = ledgerFinal.body.entries.find((e: any) => e.status === 'issued')._id;
    await SubscriptionBillingLedgerModel.findByIdAndUpdate(remainingIssuedId, {
      dueDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    });

 const overdueTick = await request(firmA.app)
  .post('/api/scheduler/run-once')
  .set('Authorization', 'Bearer ' + firmA.managerToken)
  .send({ warningMinutes: 120, renewalWindowDays: 7 });

expect(overdueTick.status).toBe(200);
expect(overdueTick.body.report.overdueInvoicesMarked).toBe(1);

    const csvRes = await request(firmA.app)
      .get('/api/billing/ledger/export.csv')
      .set('Authorization', 'Bearer ' + firmA.managerToken);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('invoiceNumber,ledgerId');
    expect(csvRes.text).toContain('"overdue"');
  });
});







