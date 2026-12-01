import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { bootstrapCompany, makePdfBuffer } from './helpers.js';
import { ServiceRequestModel } from '../src/models/service-request.model.js';
import { ClientSubscriptionModel } from '../src/models/client-subscription.model.js';

describe('Expert Reviewer Workbench & Automated Notification Engine', () => {
  it('emits missing-doc & SLA alerts, supports revision requests, and releases deliverables upon human expert sign-off', async () => {
    const firmA = await bootstrapCompany('wb-firm-a');
    const firmB = await bootstrapCompany('wb-firm-b');

    // 1. Onboard Client Organization under Firm A
    const onboard = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Horizon Manufacturing Ltd',
        gstin: '27AABCH5678E1Z2',
        adminName: 'Ananya Verma',
        adminEmail: 'ananya@horizonmfg.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboard.status).toBe(201);
    const clientCompanyId = onboard.body.clientCompany.id as string;

    const clientLogin = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'ananya@horizonmfg.test',
      password: 'ClientPass!123',
    });
    const clientToken = clientLogin.body.token as string;

    // 2. Fetch catalog and subscribe to Accounting & Double-Entry Bookkeeping (requiresExpertSignOff = true)
    const catalog = await request(firmA.app)
      .get('/api/services/catalog')
      .set('Authorization', `Bearer ${clientToken}`);
    const accountingSvc = catalog.body.services.find((s: any) => s.serviceDomain === 'ACCOUNTING');
    expect(accountingSvc).toBeDefined();

    const sub = await request(firmA.app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ serviceId: accountingSvc.id, billingCycle: 'monthly' });
    expect(sub.status).toBe(201);

    // 3. Create service request without uploading required documents -> triggers MISSING_DOCUMENTS notification
    const srRes = await request(firmA.app)
      .post('/api/service-requests')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({
        serviceId: accountingSvc.id,
        title: 'Q3 FY26 Trial Balance & Bank Reconciliation',
      });
    expect(srRes.status).toBe(201);
    const srId = srRes.body.serviceRequest.id as string;

    const clientNotifsInitial = await request(firmA.app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(clientNotifsInitial.status).toBe(200);
    expect(clientNotifsInitial.body.notifications.some((n: any) => n.type === 'MISSING_DOCUMENTS')).toBe(true);

    // 4. Simulate approaching SLA deadline and run automated SLA & Document scan
    await ServiceRequestModel.findByIdAndUpdate(srId, {
      slaDueAt: new Date(Date.now() + 30 * 60 * 1000), // 30 minutes left
    });

    const scanRes1 = await request(firmA.app)
      .post('/api/notifications/scan')
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({ warningMinutes: 120 });
    expect(scanRes1.status).toBe(200);
    expect(scanRes1.body.summary.slaWarningAlerts).toBe(1);

    // Re-running scan must deduplicate alerts (0 new duplicates)
    const scanRes2 = await request(firmA.app)
      .post('/api/notifications/scan')
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({ warningMinutes: 120 });
    expect(scanRes2.status).toBe(200);
    expect(scanRes2.body.summary.slaWarningAlerts).toBe(0);

    // 5. Upload bank statement & submit service request -> enters AWAITING_EXPERT queue
    const upload = await request(firmA.app)
      .post(`/api/service-requests/${srId}/documents`)
      .set('Authorization', `Bearer ${clientToken}`)
      .field('documentType', 'bank_statement')
      .attach('documents', makePdfBuffer('HDFC Bank Statement Q3 FY26'), {
        filename: 'hdfc-q3-fy26.pdf',
        contentType: 'application/pdf',
      });
    expect(upload.status).toBe(201);

    const submit = await request(firmA.app)
      .post(`/api/service-requests/${srId}/submit`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(submit.status).toBe(200);
    expect(submit.body.serviceRequest.processingStatus).toBe('HUMAN_REVIEW');

    // 6. Firm Manager inspects Expert Workbench queue (and Firm B cannot see Firm A's queue)
    const wbFirmA = await request(firmA.app)
      .get('/api/workbench/queue?status=HUMAN_REVIEW')
      .set('Authorization', `Bearer ${firmA.managerToken}`);
    expect(wbFirmA.status).toBe(200);
    expect(wbFirmA.body.items.some((i: any) => i.serviceRequest.id === srId)).toBe(true);

    const wbFirmB = await request(firmB.app)
      .get('/api/workbench/queue?status=HUMAN_REVIEW')
      .set('Authorization', `Bearer ${firmB.managerToken}`);
    expect(wbFirmB.status).toBe(200);
    expect(wbFirmB.body.items.some((i: any) => i.serviceRequest.id === srId)).toBe(false);

    // Client user is forbidden from accessing the internal Expert Workbench
    const wbClientBlocked = await request(firmA.app)
      .get('/api/workbench/queue')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(wbClientBlocked.status).toBe(403);

    // 7. Reviewer requests revision first -> moves back to DOCS_PENDING and notifies client
    const revDecision = await request(firmA.app)
      .post(`/api/workbench/deliverables/${srId}/decision`)
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({
        decision: 'request_revision',
        notes: 'Please attach the GSTR-2B purchase register CSV to complete ITC tie-out.',
      });
    expect(revDecision.status).toBe(200);
    expect(revDecision.body.serviceRequest.processingStatus).toBe('REQUEST_CHANGES');

    // 8. Client uploads missing purchase register, re-submits, and Reviewer approves deliverable
    await request(firmA.app)
      .post(`/api/service-requests/${srId}/documents`)
      .set('Authorization', `Bearer ${clientToken}`)
      .field('documentType', 'purchase_register')
      .attach('documents', makePdfBuffer('Purchase Register Q3 FY26'), {
        filename: 'purchase-register-q3.pdf',
        contentType: 'application/pdf',
      });

    await request(firmA.app)
      .post(`/api/service-requests/${srId}/submit`)
      .set('Authorization', `Bearer ${clientToken}`);

    const approveDecision = await request(firmA.app)
      .post(`/api/workbench/deliverables/${srId}/decision`)
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({
        decision: 'approve',
        notes: 'Verified ledger balances, GSTIN reconciliation, and trial balance footing. Approved for release.',
      });
    expect(approveDecision.status).toBe(200);
    expect(approveDecision.body.serviceRequest.processingStatus).toBe('COMPLETED');
    expect(approveDecision.body.deliverable.deliveryStatus).toBe('DELIVERED');
    expect(approveDecision.body.deliverable.expertSignOff.status).toBe('approved');

    // 9. Client receives DELIVERABLE_APPROVED notification and can mark notifications read
    const clientNotifsFinal = await request(firmA.app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(clientNotifsFinal.status).toBe(200);
    const approvedNotif = clientNotifsFinal.body.notifications.find(
      (n: any) => n.type === 'DELIVERABLE_APPROVED' && n.serviceRequestId === srId,
    );
    expect(approvedNotif).toBeDefined();

    const markRead = await request(firmA.app)
      .post(`/api/notifications/${approvedNotif.id}/read`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(markRead.status).toBe(200);
  });
});

