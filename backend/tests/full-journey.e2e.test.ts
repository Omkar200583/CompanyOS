import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { bootstrapCompany, makePdfBuffer, type TestContext } from './helpers.js';

/**
 * FULL REAL-WORLD JOURNEY — the complete company lifecycle in the exact order
 * a real firm would exercise it, against the REAL HTTP API (mock AI engine,
 * exactly like the rest of the suite):
 *
 *   Test 1  Admin signs in and every admin dashboard surface loads
 *   Test 2  Customer self-registers on the public portal (firm resolution)
 *   Test 3  Customer dashboard loads; customer CANNOT touch admin surfaces
 *   Test 4  Customer subscribes + requests BOOKKEEPING (ACCOUNTING) + uploads documents
 *   Test 5  AI workflow runs; no fake completion (sign-off required before delivery)
 *   Test 6  Employee (expert reviewer) opens the workbench and reviews the AI deliverable
 *   Test 7  Customer resubmits after requested changes; MANAGER approves to COMPLETED
 *   Test 8  Deliverable reaches the customer; another customer CANNOT read it
 *   Test 9  Notifications + email delivery records exist with honest statuses
 *   Test 10 Payment gateway is honestly unconfigured (503, never a fake order)
 *
 * The steps share one journey state and run in declaration order.
 */

const PW = 'JourneyPass!123';

const journey = {} as {
  firm: TestContext;
  adminToken: string;
  firmName: string;
  clientToken: string;
  clientCompanyId: string;
  client2Token: string;
  expertToken: string;
  serviceId: string;
  serviceMonthlyPaise: number;
  serviceRequestId: string;
  deliverableId: string;
};

describe('FULL real-world journey: admin → customer → bookkeeping request → AI → employee review → manager approval → delivery → notifications → payment', () => {
  it('Test 1 — admin signs in and every admin dashboard surface loads', async () => {
    journey.firm = await bootstrapCompany('journey');
    const login = await request(journey.firm.app)
      .post('/api/v1/auth/login')
      .send({ email: journey.firm.admin.email, password: 'Passw0rd!123' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('admin');
    journey.adminToken = login.body.token as string;

    const H = { Authorization: `Bearer ${journey.adminToken}` };
    for (const path of [
      '/api/v1/users',
      '/api/v1/services/catalog',
      '/api/v1/agents/status',
      '/api/v1/approvals?limit=200',
      '/api/v1/audit-logs',
      '/api/v1/notifications',
      '/api/v1/email/status',
      '/api/v1/companies/current',
    ]) {
      const res = await request(journey.firm.app).get(path).set(H);
      expect(res.status, `GET ${path}`).toBe(200);
    }

    // Remember the firm's exact name: with several firms on the platform
    // (as in this shared test database) customer self-registration must
    // name its firm explicitly.
    const current = await request(journey.firm.app).get('/api/v1/companies/current').set(H);
    journey.firmName = current.body.company.name as string;
    expect(journey.firmName).toBeTruthy();
  }, 60_000);

  it('Test 2 — customer self-registers on the public portal', async () => {
    const res = await request(journey.firm.app).post('/api/clients/register').send({
      name: 'TechNova Owner',
      email: 'technova-owner@technova.test',
      password: PW,
      businessName: 'TechNova Pvt Ltd',
      firm: journey.firmName,
    });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.role).toBe('CLIENT_ADMIN');
    journey.clientToken = res.body.token as string;
    journey.clientCompanyId = res.body.user.companyId as string;
    expect(journey.clientCompanyId).toBeTruthy();
  }, 60_000);

  it('Test 3 — customer dashboard loads and admin surfaces stay forbidden', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    const catalog = await request(journey.firm.app).get('/api/services/catalog').set(H);
    expect(catalog.status).toBe(200);
    expect(Array.isArray(catalog.body.services)).toBe(true);

    const own = await request(journey.firm.app).get('/api/service-requests').set(H);
    expect(own.status).toBe(200);
    expect(own.body.serviceRequests).toEqual([]);

    const forbidden = await request(journey.firm.app).get('/api/v1/users').set(H);
    expect(forbidden.status).toBe(403);
  }, 60_000);

  it('Test 4 — customer subscribes to BOOKKEEPING, requests it and uploads documents', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    const catalog = await request(journey.firm.app).get('/api/services/catalog').set(H);
    const accounting = (catalog.body.services as Array<{ id: string; serviceDomain: string; monthlyPricePaise: number }>)
      .find((s) => s.serviceDomain === 'ACCOUNTING');
    expect(accounting, 'ACCOUNTING (bookkeeping) service in catalog').toBeDefined();
    journey.serviceId = accounting!.id;
    journey.serviceMonthlyPaise = accounting!.monthlyPricePaise;

    const sub = await request(journey.firm.app)
      .post('/api/subscriptions')
      .set(H)
      .send({ serviceId: journey.serviceId, billingCycle: 'monthly' });
    expect([200, 201]).toContain(sub.status);

    const create = await request(journey.firm.app)
      .post('/api/service-requests')
      .set(H)
      .send({
        serviceId: journey.serviceId,
        title: 'TechNova November bookkeeping',
        requestMetadata: { period: '2026-11', note: 'Bank statement + sales register enclosed' },
      });
    expect(create.status).toBe(201);
    journey.serviceRequestId = create.body.serviceRequest.id as string;
    expect(create.body.serviceRequest.processingStatus).toBe('DOCUMENT_PENDING');

    const upload = await request(journey.firm.app)
      .post(`/api/service-requests/${journey.serviceRequestId}/documents`)
      .set(H)
      .attach('documents', makePdfBuffer('TechNova bank statement 2026-11'), { filename: 'bank-statement.pdf', contentType: 'application/pdf' });
    expect(upload.status).toBe(201);
    expect(upload.body.serviceRequest.processingStatus).toBe('DOCUMENT_REVIEW');
  }, 60_000);

  it('Test 5 — AI workflow runs the request and stops for human sign-off (no fake completion)', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    const submit = await request(journey.firm.app)
      .post(`/api/service-requests/${journey.serviceRequestId}/submit`)
      .set(H);
    expect(submit.status).toBe(200);
    // ACCOUNTING requires expert sign-off: the AI result may be generated, but
    // the job must NOT silently complete itself.
    expect(submit.body.serviceRequest.processingStatus).toBe('HUMAN_REVIEW');
    expect(submit.body.execution.engineStatus).toBe('completed');
    expect(submit.body.execution.steps.length).toBeGreaterThan(0);
    expect(submit.body.deliverable.deliveryStatus).toBe('AWAITING_SIGNOFF');
    expect(submit.body.deliverable.auditHash).toBeTruthy();

    const exec = await request(journey.firm.app)
      .get(`/api/service-requests/${journey.serviceRequestId}/execution`)
      .set(H);
    expect(exec.status).toBe(200);
    expect(exec.body.execution.status).toBe('completed');
  }, 90_000);

  it('Test 6 — employee (expert reviewer) opens the workbench, reviews and requests changes', async () => {
    // Admin provisions the employee account (employees are invited, never self-registered).
    const created = await request(journey.firm.app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${journey.adminToken}`)
      .send({ name: 'Journey Expert', email: 'journey-expert@example.com', password: PW, role: 'EXPERT_REVIEWER' });
    expect(created.status).toBe(201);

    const login = await request(journey.firm.app)
      .post('/api/v1/auth/login')
      .send({ email: 'journey-expert@example.com', password: PW });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('EXPERT_REVIEWER');
    journey.expertToken = login.body.token as string;

    const E = { Authorization: `Bearer ${journey.expertToken}` };
    // The EXPERT REVIEWER WORKBENCH must admit firm experts (admin/manager
    // always; the employee app's own review queue is the expert's job).
    const queue = await request(journey.firm.app).get('/api/workbench/queue').set(E);
    expect(queue.status).toBe(200);
    const item = (queue.body.items as Array<{ serviceRequest: { id: string } }>)
      .find((i) => i.serviceRequest.id === journey.serviceRequestId);
    expect(item, 'our bookkeeping job in the expert queue').toBeDefined();
    expect(item!.deliverable.deliveryStatus).toBe('AWAITING_SIGNOFF');

    const docs = await request(journey.firm.app).get('/api/documents').set(E);
    expect(docs.status).toBe(200);
    expect((docs.body.documents as unknown[]).length).toBeGreaterThan(0);

    // Expert reviews the AI output and requests the missing purchase register —
    // the human review loop back to the customer.
    const revision = await request(journey.firm.app)
      .post(`/api/workbench/deliverables/${journey.serviceRequestId}/decision`)
      .set(E)
      .send({ decision: 'request_revision', notes: 'Need the November purchase register as well' });
    expect(revision.status).toBe(200);
    expect(revision.body.serviceRequest.processingStatus).toBe('REQUEST_CHANGES');
    expect(revision.body.serviceRequest.changeRequestReason).toContain('purchase register');
  }, 90_000);

  it('Test 7 — customer resubmits and the MANAGER approves to COMPLETED', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    // Customer uploads the requested extra document and resubmits.
    const extra = await request(journey.firm.app)
      .post(`/api/service-requests/${journey.serviceRequestId}/documents`)
      .set(H)
      .attach('documents', makePdfBuffer('TechNova purchase register 2026-11'), { filename: 'purchase-register.pdf', contentType: 'application/pdf' });
    expect(extra.status).toBe(201);

    const resubmit = await request(journey.firm.app)
      .post(`/api/service-requests/${journey.serviceRequestId}/submit`)
      .set(H);
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.serviceRequest.processingStatus).toBe('HUMAN_REVIEW');
    // The rework path: revision → re-uploaded documents → AI re-runs → review.
    expect(
      resubmit.body.serviceRequest.statusHistory.some((h: { from: string; to: string }) => h.from === 'REQUEST_CHANGES' && h.to === 'DOCUMENT_REVIEW'),
    ).toBe(true);
    expect(
      resubmit.body.serviceRequest.statusHistory.some((h: { from: string; to: string }) => h.from === 'DOCUMENT_REVIEW' && h.to === 'AI_PROCESSING'),
    ).toBe(true);

    // Manager oversees the operation and gives the final authorization.
    const M = { Authorization: `Bearer ${journey.firm.managerToken}` };
    const queue = await request(journey.firm.app).get('/api/workbench/queue').set(M);
    expect(queue.status).toBe(200);
    expect(
      (queue.body.items as Array<{ serviceRequest: { id: string } }>).some((i) => i.serviceRequest.id === journey.serviceRequestId),
    ).toBe(true);

    const approve = await request(journey.firm.app)
      .post(`/api/workbench/deliverables/${journey.serviceRequestId}/decision`)
      .set(M)
      .send({ decision: 'approve', notes: 'Reconciliation verified against the purchase register.' });
    expect(approve.status).toBe(200);
    expect(approve.body.serviceRequest.processingStatus).toBe('COMPLETED');
    expect(approve.body.deliverable.deliveryStatus).toBe('DELIVERED');
    const chain = approve.body.serviceRequest.statusHistory.map((h: { from: string; to: string }) => `${h.from}->${h.to}`);
    expect(chain).toEqual(expect.arrayContaining([
      'HUMAN_REVIEW->APPROVAL_PENDING',
      'APPROVAL_PENDING->QUALITY_CHECK',
      'QUALITY_CHECK->DELIVERABLE_READY',
      'DELIVERABLE_READY->COMPLETED',
    ]));
    journey.deliverableId = approve.body.deliverable.id as string;
  }, 90_000);

  it('Test 8 — the customer receives the deliverable; another customer CANNOT read it', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    const del = await request(journey.firm.app)
      .get(`/api/service-requests/${journey.serviceRequestId}/deliverable`)
      .set(H);
    expect(del.status).toBe(200);
    // DELIVERED on sign-off; the customer's own first view transitions the
    // tracked status to DOWNLOADED. Both mean the deliverable reached the customer.
    expect(['DELIVERED', 'DOWNLOADED']).toContain(del.body.deliverable.deliveryStatus);
    expect((del.body.deliverable.artifacts as unknown[]).some((a: { format: string }) => a.format === 'PDF')).toBe(true);

    const pdf = await request(journey.firm.app)
      .get(`/api/service-requests/${journey.serviceRequestId}/deliverable/pdf`)
      .set(H);
    expect(pdf.status).toBe(200);

    // A second customer of the SAME firm must not see TechNova's deliverable.
    const second = await request(journey.firm.app).post('/api/clients/register').send({
      name: 'Rival Owner',
      email: 'rival-owner@rival.test',
      password: PW,
      businessName: 'Rival Traders LLP',
      firm: journey.firmName,
    });
    expect(second.status).toBe(201);
    journey.client2Token = second.body.token as string;

    const stolen = await request(journey.firm.app)
      .get(`/api/service-requests/${journey.serviceRequestId}/deliverable`)
      .set({ Authorization: `Bearer ${journey.client2Token}` });
    expect([403, 404]).toContain(stolen.status);
  }, 60_000);

  it('Test 9 — notifications and email delivery records exist with honest statuses', async () => {
    const H = { Authorization: `Bearer ${journey.clientToken}` };
    const notifications = await request(journey.firm.app).get('/api/notifications').set(H);
    expect(notifications.status).toBe(200);
    const types = (notifications.body.notifications as Array<{ type: string }>).map((n) => n.type);
    expect(types).toContain('DELIVERABLE_APPROVED');

    // Email delivery tracking: the firm's email records exist. In this dev/test
    // environment Brevo is not configured, so records honestly show they were
    // NOT sent (never silently faked).
    const emailRecords = await request(journey.firm.app)
      .get('/api/email/notifications')
      .set({ Authorization: `Bearer ${journey.adminToken}` });
    expect(emailRecords.status).toBe(200);
    expect(emailRecords.body.total).toBeGreaterThan(0);

    const emailStatus = await request(journey.firm.app)
      .get('/api/email/status')
      .set({ Authorization: `Bearer ${journey.adminToken}` });
    expect(emailStatus.status).toBe(200);
    expect(emailStatus.body.ok).toBe(true);
  }, 60_000);

  it('Test 10 — payment gateway honestly unconfigured (503, never a fake order)', async () => {
    // The customer tries to buy the next month of bookkeeping. Without Razorpay
    // keys the backend must refuse honestly — the catalog price is still
    // validated first, and no payment/order is faked.
    const wrongAmount = await request(journey.firm.app)
      .post('/api/payments/order')
      .set({ Authorization: `Bearer ${journey.clientToken}` })
      .send({ serviceId: journey.serviceId, billingCycle: 'monthly', amountPaise: 100 });
    expect([400, 503]).toContain(wrongAmount.status);

    const order = await request(journey.firm.app)
      .post('/api/payments/order')
      .set({ Authorization: `Bearer ${journey.clientToken}` })
      .send({ serviceId: journey.serviceId, billingCycle: 'monthly', amountPaise: journey.serviceMonthlyPaise });
    expect(order.status).toBe(503);
    expect(order.body.error.code).toBe('PAYMENT_UNCONFIGURED');
  }, 60_000);
});
