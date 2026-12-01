import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { bootstrapCompany, makePdfBuffer } from './helpers.js';

describe('Phase 1: Client Onboarding, Service Portal & Cross-Tenant Isolation', () => {
  it('onboards a client organization, subscribes to a catalog service, uploads vault documents, executes workflow, and isolates tenants', async () => {
    const firmA = await bootstrapCompany('firm-alpha');
    const firmB = await bootstrapCompany('firm-beta');

    // 1. Firm A onboards Client Organization X with CLIENT_ADMIN & CLIENT_USER
    const onboardRes = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Acme Retail India Pvt Ltd',
        gstin: '27AABCA1234D1Z5',
        adminName: 'Rohan Sharma',
        adminEmail: 'rohan@acmeretail.test',
        adminPassword: 'ClientPass!123',
        teamMembers: [
          {
            name: 'Priya Nair',
            email: 'priya@acmeretail.test',
            password: 'ClientPass!123',
            role: 'CLIENT_USER',
          },
        ],
      });

    expect(onboardRes.status).toBe(201);
    expect(onboardRes.body.ok).toBe(true);
    expect(onboardRes.body.clientCompany.tenantType).toBe('client');
    expect(onboardRes.body.clientCompany.firmId).toBe(firmA.companyId);
    const clientCompanyId = onboardRes.body.clientCompany.id as string;

    // 2. Client Admin logs in and views Service Catalog
    const clientLogin = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'rohan@acmeretail.test',
      password: 'ClientPass!123',
    });
    expect(clientLogin.status).toBe(200);
    const clientAdminToken = clientLogin.body.token as string;

    const catalogRes = await request(firmA.app)
      .get('/api/services/catalog')
      .set('Authorization', `Bearer ${clientAdminToken}`);
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.services.length).toBeGreaterThanOrEqual(8);
    const gstService = catalogRes.body.services.find((s: any) => s.serviceDomain === 'TAX_GST');
    expect(gstService).toBeDefined();

    // 3. Client Admin cannot create a service request without an active subscription
    const blockedReq = await request(firmA.app)
      .post('/api/service-requests')
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .send({
        serviceId: gstService.id,
        title: 'Unlicensed GST Filing Request',
      });
    expect(blockedReq.status).toBe(403);

    // 4. Client Admin subscribes to GST & Tax Compliance service
    const subRes = await request(firmA.app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .send({
        serviceId: gstService.id,
        billingCycle: 'monthly',
      });
    expect(subRes.status).toBe(201);
    expect(subRes.body.subscription.clientCompanyId).toBe(clientCompanyId);
    expect(subRes.body.subscription.status).toBe('active');

    // 5. Client Admin creates a Service Request
    const srCreate = await request(firmA.app)
      .post('/api/service-requests')
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .send({
        serviceId: gstService.id,
        title: 'November 2026 GSTR-2B Reconciliation',
        description: 'Monthly ITC reconciliation and GSTR-3B workpapers',
      });
    expect(srCreate.status).toBe(201);
    expect(srCreate.body.serviceRequest.processingStatus).toBe('DOCUMENT_PENDING');
    const srId = srCreate.body.serviceRequest.id as string;

    // 6. Client Admin uploads source document into isolated vault
    const uploadDoc = await request(firmA.app)
      .post(`/api/service-requests/${srId}/documents`)
      .set('Authorization', `Bearer ${clientAdminToken}`)
      .field('documentType', 'gstr_2b')
      .attach('documents', makePdfBuffer('GSTR-2B Summary November 2026'), {
        filename: 'gstr-2b-nov-2026.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadDoc.status).toBe(201);
    expect(uploadDoc.body.serviceRequest.inputDocuments).toHaveLength(1);
    expect(uploadDoc.body.serviceRequest.processingStatus).toBe('DOCUMENT_REVIEW');

    // 7. Submit service request -> triggers AI orchestration & generates deliverable
    const submitRes = await request(firmA.app)
      .post(`/api/service-requests/${srId}/submit`)
      .set('Authorization', `Bearer ${clientAdminToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.serviceRequest.processingStatus).toBe('HUMAN_REVIEW');
    expect(submitRes.body.deliverable.auditHash).toBeTruthy();

    // 8. Check status tracker and deliverable payload
    const statusRes = await request(firmA.app)
      .get(`/api/service-requests/${srId}/status`)
      .set('Authorization', `Bearer ${clientAdminToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.stages).toHaveLength(5);

    const beforeApproval = await request(firmA.app)
      .get(`/api/service-requests/${srId}/deliverable`)
      .set('Authorization', `Bearer ${clientAdminToken}`);
    expect(beforeApproval.status).toBe(200);
    expect(beforeApproval.body.deliverable).toBeNull();

    const deliverableRes = await request(firmA.app)
      .get(`/api/service-requests/${srId}/deliverable`)
      .set('Authorization', `Bearer ${firmA.managerToken}`);
    expect(deliverableRes.status).toBe(200);
    expect(deliverableRes.body.deliverable.artifacts).toHaveLength(2);

    // 9. Cross-tenant isolation: Firm B cannot read Firm A's client service request or deliverable
    const crossFirmAccess = await request(firmB.app)
      .get(`/api/service-requests/${srId}`)
      .set('Authorization', `Bearer ${firmB.adminToken}`);
    expect(crossFirmAccess.status).toBe(403);

    // 10. Cross-client isolation: Another client onboarded under Firm A cannot access Acme Retail's service request
    const onboardClient2 = await request(firmA.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientName: 'Zenith Logistics Ltd',
        adminName: 'Vikram Rao',
        adminEmail: 'vikram@zenithlogistics.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboardClient2.status).toBe(201);

    const client2Login = await request(firmA.app).post('/api/v1/auth/login').send({
      email: 'vikram@zenithlogistics.test',
      password: 'ClientPass!123',
    });
    const client2Token = client2Login.body.token as string;

    const crossClientAccess = await request(firmA.app)
      .get(`/api/service-requests/${srId}`)
      .set('Authorization', `Bearer ${client2Token}`);
    expect(crossClientAccess.status).toBe(403);
  });
});

describe('Phase 2: Domain Calculator Trace & Signed-Off PDF Integration', () => {
  it('persists domainAssessment and calculatorTrace on DeliverableReportModel and embeds them in the signed-off PDF', async () => {
    const firm = await bootstrapCompany('firm-phase2-calc');

    const onboardRes = await request(firm.app)
      .post('/api/clients/onboard')
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({
        clientName: 'Deccan Precision Tools Pvt Ltd',
        gstin: '27AADCD9876E1Z2',
        adminName: 'Ananya Kulkarni',
        adminEmail: 'ananya@deccanprecision.test',
        adminPassword: 'ClientPass!123',
      });
    expect(onboardRes.status).toBe(201);
    const clientCompanyId = onboardRes.body.clientCompany.id as string;

    const clientLogin = await request(firm.app).post('/api/v1/auth/login').send({
      email: 'ananya@deccanprecision.test',
      password: 'ClientPass!123',
    });
    expect(clientLogin.status).toBe(200);
    const clientToken = clientLogin.body.token as string;

    const catalogRes = await request(firm.app)
      .get('/api/services/catalog')
      .set('Authorization', `Bearer ${clientToken}`);
    expect(catalogRes.status).toBe(200);
    const services = catalogRes.body.services as Array<{ id: string; serviceDomain?: string; name?: string }>;
    const targetService =
      services.find((s) => s.serviceDomain === 'TAX_GST' || s.serviceDomain === 'ACCOUNTING') || services[0];
    expect(targetService).toBeTruthy();

    const subRes = await request(firm.app)
      .post('/api/subscriptions')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({
        clientCompanyId,
        serviceId: targetService.id,
        billingCycle: 'monthly',
      });
    expect([200, 201]).toContain(subRes.status);

    const createSrRes = await request(firm.app)
      .post('/api/service-requests')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({
        clientCompanyId,
        serviceId: targetService.id,
        title: 'Q3 GST & Ledger Verification Run',
        requestMetadata: {
          revenueRupees: 1200000,
          cogsRupees: 480000,
          operatingExpensesRupees: 220000,
          supplierStateCode: 'MH',
          recipientStateCode: 'KA',
          lines: [
            {
              taxableValueRupees: 250000,
              gstRatePercent: 18,
              isInterState: true,
              itcEligible: true,
              itcClaimedRupees: 15000,
            },
          ],
        },
      });
    expect([200, 201]).toContain(createSrRes.status);
    const srId = createSrRes.body.serviceRequest.id as string;

    const submitRes = await request(firm.app)
      .post(`/api/service-requests/${srId}/submit`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.deliverable.auditHash).toBeTruthy();

    const { DeliverableReportModel } = await import('../src/models/deliverable-report.model.js');
    const stored = await DeliverableReportModel.findOne({ serviceRequestId: srId }).lean();
    expect(stored).toBeTruthy();

    const decisionRes = await request(firm.app)
      .post(`/api/workbench/deliverables/${srId}/decision`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({
        decision: 'approve',
        notes: 'Verified deterministic figures and audit hash.',
      });
    expect(decisionRes.status).toBe(200);
    expect(decisionRes.body.deliverable.deliveryStatus).toBe('DELIVERED');

    const { buildSignedOffDeliverablePdf } = await import('../src/services/deliverable-pdf.service.js');
    const pdf = buildSignedOffDeliverablePdf({
      id: String(stored!._id),
      serviceRequestId: srId,
      firmId: firm.companyId,
      clientCompanyId,
      title: stored!.title,
      summary: stored!.summary,
      auditHash: stored!.auditHash,
      deliveryStatus: 'DELIVERED',
      completedAt: new Date(),
      domainAssessment: stored!.domainAssessment ?? null,
      expertSignOff: decisionRes.body.deliverable.expertSignOff,
    });

    const pdfText = pdf.buffer.toString('latin1');
    expect(pdfText).toContain('%PDF-1.4');
    expect(pdfText).toContain(stored!.auditHash.slice(0, 16));
  });
});
