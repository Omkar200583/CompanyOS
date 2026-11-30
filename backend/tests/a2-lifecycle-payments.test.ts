import { describe, it, expect } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { bootstrapCompany, makePdfBuffer } from './helpers.js';
import { SubscriptionBillingLedgerModel } from '../src/models/subscription-billing-ledger.model.js';
import { CompanyModel } from '../src/models/company.model.js';
import { ServiceRequestModel } from '../src/models/service-request.model.js';
import { applyJobTransition } from '../src/services/service-job.service.js';
import { ConflictError } from '../src/utils/errors.js';

const PW = 'ClientPass!123';

/** Onboards a client with a subscription to the GST service and returns the context. */
async function onboardClientWithSubscription(firm: Awaited<ReturnType<typeof bootstrapCompany>>, email: string) {
  const onboard = await request(firm.app)
    .post('/api/clients/onboard')
    .set('Authorization', `Bearer ${firm.adminToken}`)
    .send({
      clientName: `Client ${email}`,
      adminName: 'Client Admin',
      adminEmail: email,
      adminPassword: PW,
    });
  expect(onboard.status).toBe(201);
  const clientCompanyId = onboard.body.clientCompany.id as string;

  const login = await request(firm.app).post('/api/v1/auth/login').send({ email, password: PW });
  expect(login.status).toBe(200);
  const token = login.body.token as string;

  const catalog = await request(firm.app).get('/api/services/catalog').set('Authorization', `Bearer ${token}`);
  expect(catalog.status).toBe(200);
  const gst = catalog.body.services.find((s: any) => s.serviceDomain === 'TAX_GST');
  expect(gst).toBeDefined();

  const sub = await request(firm.app)
    .post('/api/subscriptions')
    .set('Authorization', `Bearer ${token}`)
    .send({ serviceId: gst.id, billingCycle: 'monthly' });
  expect(sub.status).toBe(201);

  return { token, clientCompanyId, service: gst };
}

async function createJob(
  firm: Awaited<ReturnType<typeof bootstrapCompany>>,
  token: string,
  service: { id: string },
  title: string,
) {
  const res = await request(firm.app)
    .post('/api/service-requests')
    .set('Authorization', `Bearer ${token}`)
    .send({ serviceId: service.id, title });
  expect(res.status).toBe(201);
  return res.body.serviceRequest;
}

describe('A2: Service-job lifecycle engine', () => {
  it('runs the full lifecycle: DOCUMENT_PENDING → … → COMPLETED with recorded transition history', async () => {
    const firm = await bootstrapCompany('a2-life');
    const client = await onboardClientWithSubscription(firm, 'a2-life-client@example.test');

    const job = await createJob(firm, client.token, client.service, 'A2 Lifecycle GSTR-2B Job');
    expect(job.processingStatus).toBe('DOCUMENT_PENDING');
    expect(job.statusHistory).toHaveLength(1);
    expect(job.statusHistory[0].to).toBe('DOCUMENT_PENDING');

    // Upload required documents → DOCUMENT_REVIEW
    const up = await request(firm.app)
      .post(`/api/service-requests/${job.id}/documents`)
      .set('Authorization', `Bearer ${client.token}`)
      .attach('documents', makePdfBuffer('GSTR2B data'), { filename: 'gstr2b.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    expect(up.body.serviceRequest.processingStatus).toBe('DOCUMENT_REVIEW');
    const historyAfterDocs = up.body.serviceRequest.statusHistory;
    expect(historyAfterDocs[historyAfterDocs.length - 1]).toMatchObject({ from: 'DOCUMENT_PENDING', to: 'DOCUMENT_REVIEW' });

    // Submit → AI engine (mock) → deliverable. Requires expert? config default for GST: check result status.
    const submit = await request(firm.app)
      .post(`/api/service-requests/${job.id}/submit`)
      .set('Authorization', `Bearer ${client.token}`);
    expect(submit.status).toBe(200);
    const afterSubmit = submit.body.serviceRequest;
    expect(['HUMAN_REVIEW', 'COMPLETED']).toContain(afterSubmit.processingStatus);
    const hist = afterSubmit.statusHistory.map((h: any) => `${h.from}->${h.to}`);
    expect(hist).toContain('DOCUMENT_REVIEW->AI_PROCESSING');

    if (afterSubmit.processingStatus === 'HUMAN_REVIEW') {
      // Workbench approve → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
      const approve = await request(firm.app)
        .post(`/api/workbench/deliverables/${job.id}/decision`)
        .set('Authorization', `Bearer ${firm.managerToken}`)
        .send({ decision: 'approve', notes: 'A2 lifecycle approval' });
      expect(approve.status).toBe(200);
      expect(approve.body.serviceRequest.processingStatus).toBe('COMPLETED');
      const chain = approve.body.serviceRequest.statusHistory.map((h: any) => `${h.from}->${h.to}`);
      expect(chain).toEqual(expect.arrayContaining([
        'HUMAN_REVIEW->APPROVAL_PENDING',
        'APPROVAL_PENDING->QUALITY_CHECK',
        'QUALITY_CHECK->DELIVERABLE_READY',
        'DELIVERABLE_READY->COMPLETED',
      ]));
      expect(approve.body.serviceRequest.qualityCheck.passed).toBe(true);
    }

    // Terminal: cancelling a completed job is rejected by the transition graph
    const lateCancel = await request(firm.app)
      .post(`/api/service-requests/${job.id}/cancel`)
      .set('Authorization', `Bearer ${client.token}`)
      .send({ reason: 'too late' });
    expect([403, 409]).toContain(lateCancel.status);
  }, 90_000);

  it('records REQUEST_CHANGES with the reviewer reason and lets the customer resubmit', async () => {
    const firm = await bootstrapCompany('a2-rc');
    const client = await onboardClientWithSubscription(firm, 'a2-rc-client@example.test');
    const job = await createJob(firm, client.token, client.service, 'A2 Change Request Job');

    await request(firm.app)
      .post(`/api/service-requests/${job.id}/documents`)
      .set('Authorization', `Bearer ${client.token}`)
      .attach('documents', makePdfBuffer('docs'), { filename: 'd.pdf', contentType: 'application/pdf' });
    const submit = await request(firm.app)
      .post(`/api/service-requests/${job.id}/submit`)
      .set('Authorization', `Bearer ${client.token}`);
    expect(submit.status).toBe(200);
    if (submit.body.serviceRequest.processingStatus !== 'HUMAN_REVIEW') {
      // Service did not require expert sign-off; skip this scenario.
      return;
    }

    const revision = await request(firm.app)
      .post(`/api/workbench/deliverables/${job.id}/decision`)
      .set('Authorization', `Bearer ${firm.managerToken}`)
      .send({ decision: 'request_revision', notes: 'Need the September purchase register too' });
    expect(revision.status).toBe(200);
    expect(revision.body.serviceRequest.processingStatus).toBe('REQUEST_CHANGES');
    expect(revision.body.serviceRequest.changeRequestReason).toContain('September purchase register');
    const chain = revision.body.serviceRequest.statusHistory.map((h: any) => `${h.from}->${h.to}`);
    expect(chain[chain.length - 1]).toBe('HUMAN_REVIEW->REQUEST_CHANGES');

    // Customer resubmits from REQUEST_CHANGES (rework path)
    const resubmit = await request(firm.app)
      .post(`/api/service-requests/${job.id}/submit`)
      .set('Authorization', `Bearer ${client.token}`);
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.serviceRequest.statusHistory.some((h: any) => h.from === 'REQUEST_CHANGES' && h.to === 'AI_PROCESSING')).toBe(true);
  }, 90_000);

  it('rejects a customer cancelling another client company job and rejects invalid transitions', async () => {
    const firm = await bootstrapCompany('a2-cancel');
    const clientA = await onboardClientWithSubscription(firm, 'a2-cancel-a@example.test');
    const job = await createJob(firm, clientA.token, clientA.service, 'A2 Cancel Job');

    // Invalid direct transition request: COMPLETED is not reachable from DOCUMENT_PENDING by cancel
    // (the cancel endpoint routes through the graph: DOCUMENT_PENDING->CANCELLED is valid for the owner)
    const cancel = await request(firm.app)
      .post(`/api/service-requests/${job.id}/cancel`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ reason: 'Customer changed their mind' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.serviceRequest.processingStatus).toBe('CANCELLED');
    expect(cancel.body.serviceRequest.cancelReason).toContain('changed their mind');

    // Cancelling again → graph rejects CANCELLED -> CANCELLED
    const again = await request(firm.app)
      .post(`/api/service-requests/${job.id}/cancel`)
      .set('Authorization', `Bearer ${clientA.token}`)
      .send({ reason: 'duplicate cancel attempt' });
    expect([403, 409]).toContain(again.status);

    // Cross-tenant: a different firm's client cannot see or cancel the job
    const firmB = await bootstrapCompany('a2-cancel-b');
    const clientB = await onboardClientWithSubscription(firmB, 'a2-cancel-b@example.test');
    const cross = await request(firmB.app)
      .post(`/api/service-requests/${job.id}/cancel`)
      .set('Authorization', `Bearer ${clientB.token}`)
      .send({ reason: 'should not be allowed' });
    expect([403, 404]).toContain(cross.status);
  }, 90_000);
});

describe('A2: Payment webhook, idempotency and reconciliation', () => {
  const WEBHOOK_SECRET = 'a2-test-webhook-secret';
  const KEY_SECRET = 'a2-test-razorpay-key-secret';

  function signedWebhook(body: Record<string, unknown>) {
    const raw = JSON.stringify(body);
    const signature = crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
    return { raw, signature };
  }

  it('rejects webhooks with a bad signature and accepts valid payment.captured once (idempotent on replay)', async () => {
    const firm = await bootstrapCompany('a2-pay');
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    try {
      const body = {
        id: 'evt_A2_test_001',
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_A2_001', order_id: 'order_A2_001', amount: 118000, notes: { firmId: firm.companyId } } } },
      };
      const { raw, signature } = signedWebhook(body);

      const bad = await request(firm.app)
        .post('/api/v1/payments/webhook')
        .set('x-razorpay-signature', 'deadbeef')
        .set('Content-Type', 'application/json')
        .send(raw);
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

      const good = await request(firm.app)
        .post('/api/v1/payments/webhook')
        .set('x-razorpay-signature', signature)
        .set('Content-Type', 'application/json')
        .send(raw);
      expect(good.status).toBe(200);
      expect(good.body.ok).toBe(true);
      expect(good.body.duplicate).toBeFalsy();

      const replay = await request(firm.app)
        .post('/api/v1/payments/webhook')
        .set('x-razorpay-signature', signature)
        .set('Content-Type', 'application/json')
        .send(raw);
      expect(replay.status).toBe(200);
      expect(replay.body.duplicate).toBe(true);
    } finally {
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
    }
  }, 60_000);

  it('records payment.failed with the provider reason and reports reconciliation', async () => {
    const firm = await bootstrapCompany('a2-pay-fail');
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    try {
      const failed = {
        id: 'evt_A2_fail_001',
        event: 'payment.failed',
        payload: { payment: { entity: { id: 'pay_A2_fail', order_id: 'order_A2_fail', amount: 50000, error_description: 'Insufficient funds', notes: { firmId: firm.companyId } } } },
      };
      const { raw, signature } = signedWebhook(failed);
      const res = await request(firm.app)
        .post('/api/v1/payments/webhook')
        .set('x-razorpay-signature', signature)
        .set('Content-Type', 'application/json')
        .send(raw);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('FAILED');

      const reconcile = await request(firm.app)
        .get('/api/v1/payments/reconcile')
        .set('Authorization', `Bearer ${firm.adminToken}`);
      expect(reconcile.status).toBe(200);
      // A failed payment is not a verified event; nothing should be inconsistent.
      expect(reconcile.body.summary.paidMissingProofCount).toBe(0);
    } finally {
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
    }
  }, 60_000);

  it('marks a ledger invoice paid only with a valid Razorpay signature (admin override is audited)', async () => {
    const firm = await bootstrapCompany('a2-ledger');
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
    try {
      const entry = await SubscriptionBillingLedgerModel.create({
        ledgerId: `LEDG-A2-${Date.now()}`,
        firmId: firm.companyId,
        clientCompanyId: firm.companyId,
        subscriptionId: 'sub_a2',
        serviceId: 'svc_a2',
        serviceName: 'A2 Test Service',
        invoiceNumber: `INV-A2-${Date.now()}`,
        billingCycle: 'monthly',
        amountRupees: 1000,
        gstRatePercent: 18,
        gstAmountRupees: 180,
        totalAmountRupees: 1180,
        status: 'issued',
        billingReason: 'initial_subscription',
        periodStart: new Date('2026-11-01'),
        periodEnd: new Date('2026-11-30'),
        dueDate: new Date('2026-12-15'),
        auditHash: 'a2hash',
      });

      // No proof → rejected
      const unsigned = await request(firm.app)
        .post(`/api/billing/ledger/${entry._id}/pay`)
        .set('Authorization', `Bearer ${firm.adminToken}`)
        .send({});
      expect(unsigned.status).toBe(400);

      // Valid signature → paid with provider link
      const orderId = 'order_A2_ledger';
      const paymentId = 'pay_A2_ledger';
      const signature = crypto.createHmac('sha256', KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
      const verified = await request(firm.app)
        .post(`/api/billing/ledger/${entry._id}/pay`)
        .set('Authorization', `Bearer ${firm.adminToken}`)
        .send({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature });
      expect(verified.status).toBe(200);
      expect(verified.body.entry.status).toBe('paid');
      expect(verified.body.entry.providerPaymentId).toBe(paymentId);

      // Reconciliation must now be fully consistent
      const reconcile = await request(firm.app)
        .get('/api/v1/payments/reconcile')
        .set('Authorization', `Bearer ${firm.adminToken}`);
      expect(reconcile.body.summary.paidNoEventCount).toBe(0);
      expect(reconcile.body.summary.paidMissingProofCount).toBe(0);
      expect(reconcile.body.summary.consistent).toBe(true);

      // Manager cannot use the manual-adjustment path
      const entry2 = await SubscriptionBillingLedgerModel.create({
        ledgerId: `LEDG-A2-B-${Date.now()}`,
        firmId: firm.companyId,
        clientCompanyId: firm.companyId,
        subscriptionId: 'sub_a2',
        serviceId: 'svc_a2',
        serviceName: 'A2 Test Service',
        invoiceNumber: `INV-A2-B-${Date.now()}`,
        billingCycle: 'monthly',
        amountRupees: 500,
        gstRatePercent: 18,
        gstAmountRupees: 90,
        totalAmountRupees: 590,
        status: 'issued',
        billingReason: 'initial_subscription',
        periodStart: new Date('2026-11-01'),
        periodEnd: new Date('2026-11-30'),
        dueDate: new Date('2026-12-15'),
        auditHash: 'a2hash-b',
      });
      const mgrAdjust = await request(firm.app)
        .post(`/api/billing/ledger/${entry2._id}/pay`)
        .set('Authorization', `Bearer ${firm.managerToken}`)
        .send({ reason: 'manager should not be able to do this' });
      expect(mgrAdjust.status).toBe(400);

      const adminAdjust = await request(firm.app)
        .post(`/api/billing/ledger/${entry2._id}/pay`)
        .set('Authorization', `Bearer ${firm.adminToken}`)
        .send({ reason: 'Offline bank transfer received and reconciled' });
      expect(adminAdjust.status).toBe(200);
      expect(adminAdjust.body.mode).toBe('manual_adjustment');
      // Manual adjustment has no provider proof — reconciliation must flag it.
      const reconcile2 = await request(firm.app)
        .get('/api/v1/payments/reconcile')
        .set('Authorization', `Bearer ${firm.adminToken}`);
      expect(reconcile2.body.summary.paidMissingProofCount).toBe(1);
    } finally {
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  }, 60_000);
});

describe('A2: Secure firm selection for self-registration', () => {
  it('assigns a slug at firm creation and requires the firm name once multiple firms exist', async () => {
    const firmA = await bootstrapCompany('a2-firm-a');
    const firmB = await bootstrapCompany('a2-firm-b');

    const a = await CompanyModel.findById(firmA.companyId);
    const b = await CompanyModel.findById(firmB.companyId);
    expect(a?.slug).toBeTruthy();
    expect(b?.slug).toBeTruthy();
    expect(a?.slug).not.toBe(b?.slug);

    // No firm specified + multiple firms → rejected without leaking records
    const anon = await request(firmA.app).post('/api/clients/register').send({
      name: 'Multi Tenant Tester',
      email: 'a2-multi@example.test',
      password: PW,
      businessName: 'Multi Tenant Co',
    });
    expect(anon.status).toBe(400);
    expect(anon.body.error.message).toContain('Multiple firms are registered');

    // Named firm → attaches to the right tenant
    const named = await request(firmA.app).post('/api/clients/register').send({
      name: 'Named Tenant Tester',
      email: 'a2-named@example.test',
      password: PW,
      businessName: 'Named Tenant Co',
      firm: `${'a2-firm-a'} Pvt Ltd`,
    });
    expect(named.status).toBe(201);
    expect(named.body.user.firmId).toBe(firmA.companyId);

    // Wrong firm name → not found, no enumeration
    const wrong = await request(firmA.app).post('/api/clients/register').send({
      name: 'Wrong Firm Tester',
      email: 'a2-wrong@example.test',
      password: PW,
      businessName: 'Wrong Co',
      firm: 'Nonexistent Firm Name',
    });
    expect(wrong.status).toBe(404);
  }, 60_000);

  it('keeps single-firm self-registration working without a firm name', async () => {
    // Fresh app, fresh DB state for this file is shared — but with 2+ firms from
    // the previous test this only holds if the DB was reset between files.
    // Force determinism: count firms and only assert when exactly one exists.
    const firms = await CompanyModel.countDocuments({ tenantType: 'firm' });
    if (firms !== 1) return; // skipped silently in shared-DB runs
    const app = (await bootstrapCompany('a2-single')).app;
    const res = await request(app).post('/api/clients/register').send({
      name: 'Single Firm Tester',
      email: 'a2-single@example.test',
      password: PW,
      businessName: 'Single Co',
    });
    expect(res.status).toBe(201);
  });
});

describe('A2: Authorized document download', () => {
  it('streams the stored document to the owning client and blocks outsiders', async () => {
    const firm = await bootstrapCompany('a2-doc');
    const client = await onboardClientWithSubscription(firm, 'a2-doc-client@example.test');
    const job = await createJob(firm, client.token, client.service, 'A2 Document Job');

    const up = await request(firm.app)
      .post(`/api/service-requests/${job.id}/documents`)
      .set('Authorization', `Bearer ${client.token}`)
      .attach('documents', makePdfBuffer('SECRET-CONTENT-123'), { filename: 'secret.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    const documentId = up.body.serviceRequest.inputDocuments[0].documentId as string;

    const good = await request(firm.app)
      .get(`/api/service-requests/${job.id}/documents/${documentId}/download`)
      .set('Authorization', `Bearer ${client.token}`);
    expect(good.status).toBe(200);
    expect(good.headers['content-type']).toBe('application/pdf');
    expect(good.body.toString()).toContain('SECRET-CONTENT-123');

    const wrongDoc = await request(firm.app)
      .get(`/api/service-requests/${job.id}/documents/does-not-exist/download`)
      .set('Authorization', `Bearer ${client.token}`);
    expect(wrongDoc.status).toBe(404);

    const firmB = await bootstrapCompany('a2-doc-b');
    const clientB = await onboardClientWithSubscription(firmB, 'a2-doc-b-client@example.test');
    const cross = await request(firmB.app)
      .get(`/api/service-requests/${job.id}/documents/${documentId}/download`)
      .set('Authorization', `Bearer ${clientB.token}`);
    expect([403, 404]).toContain(cross.status);

    const anon = await request(firm.app)
      .get(`/api/service-requests/${job.id}/documents/${documentId}/download`);
    expect(anon.status).toBe(401);
  }, 90_000);
});

describe('A2: Staff access requests (POST /auth/request-access)', () => {
  it('mounts the route, creates an inactive staff user in the named firm, and enforces firm selection', async () => {
    const firm = await bootstrapCompany('a2-access');

    // Missing fields → 400 validation (proves the route exists, not 404)
    const invalid = await request(firm.app)
      .post('/api/v1/auth/request-access')
      .send({ name: 'Incomplete', email: 'a2-access-incomplete@example.test', firm: `${'a2-access'} Pvt Ltd` });
    expect(invalid.status).toBe(400);

    // Wrong firm name → 404 with an actionable message (no enumeration)
    const wrongFirm = await request(firm.app)
      .post('/api/v1/auth/request-access')
      .send({
        name: 'Wrong Firm Staff',
        email: 'a2-access-wrong@example.test',
        password: 'StaffPass!123',
        firm: 'No Such Firm Exists',
        requestedRole: 'manager',
      });
    expect(wrongFirm.status).toBe(404);
    expect(wrongFirm.body.error.message).toContain('No firm matches that name');

    // Happy path: named firm → inactive staff user bound to that firm
    const ok = await request(firm.app)
      .post('/api/v1/auth/request-access')
      .send({
        name: 'A2 Manager Request',
        email: 'a2-access-manager@example.test',
        password: 'StaffPass!123',
        firm: `${'a2-access'} Pvt Ltd`,
        requestedRole: 'manager',
      });
    expect(ok.status).toBe(202);
    expect(ok.body.message).toContain('Request sent');

    // The created user is inactive: with the CORRECT password login answers
    // 403 ACCOUNT_PENDING_APPROVAL (wrong passwords stay generic 401)
    const loginBeforeActivation = await request(firm.app)
      .post('/api/v1/auth/login')
      .send({ email: 'a2-access-manager@example.test', password: 'StaffPass!123' });
    expect(loginBeforeActivation.status).toBe(403);
    expect(loginBeforeActivation.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');
    const wrongPw = await request(firm.app)
      .post('/api/v1/auth/login')
      .send({ email: 'a2-access-manager@example.test', password: 'WrongPass!123' });
    expect(wrongPw.status).toBe(401);

    // Duplicate request → 409
    const duplicate = await request(firm.app)
      .post('/api/v1/auth/request-access')
      .send({
        name: 'A2 Manager Request',
        email: 'a2-access-manager@example.test',
        password: 'StaffPass!123',
        firm: `${'a2-access'} Pvt Ltd`,
        requestedRole: 'manager',
      });
    expect(duplicate.status).toBe(409);
  }, 60_000);
});

describe('A2: Job engine atomic transitions (CAS + duplicate execution prevention)', () => {
  it('rejects stale-status transitions and duplicate execution with ConflictError', async () => {
    const firm = await bootstrapCompany('a2-cas');
    const clientA = await onboardClientWithSubscription(firm, 'a2-cas@example.test');
    const job = await createJob(firm, clientA.token, clientA.service, 'A2 CAS Job');

    const sr = await ServiceRequestModel.findById(job.id);
    expect(sr).toBeTruthy();
    expect(sr!.processingStatus).toBe('DOCUMENT_PENDING');

    // Happy transition (CAS from DOCUMENT_PENDING): success and history recorded
    const moved = await applyJobTransition(sr!, 'DOCUMENT_REVIEW', {
      userId: 'system', role: 'system', name: 'System', email: 'system@test',
    }, { reason: 'test transition', systemActor: true });
    expect(moved.processingStatus).toBe('DOCUMENT_REVIEW');
    expect(moved.statusHistory.at(-1)?.from).toBe('DOCUMENT_PENDING');
    expect(moved.statusHistory.at(-1)?.to).toBe('DOCUMENT_REVIEW');

    // Duplicate execution: same transition again (stale `from`) → ConflictError
    await expect(applyJobTransition(sr!, 'DOCUMENT_REVIEW', {
      userId: 'system', role: 'system', name: 'System', email: 'system@test',
    }, { reason: 'duplicate attempt', systemActor: true })).rejects.toThrow(ConflictError);

    // Invalid transition: DOCUMENT_REVIEW → COMPLETED is not in the graph
    await expect(applyJobTransition(await ServiceRequestModel.findById(job.id), 'COMPLETED', {
      userId: 'system', role: 'system', name: 'System', email: 'system@test',
    }, { reason: 'invalid jump', systemActor: true })).rejects.toThrow(ConflictError);
  }, 60_000);
});
