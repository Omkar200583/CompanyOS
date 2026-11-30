import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { bootstrapCompany } from './helpers.js';
import { mockEngineState, resetMockEngine } from './mock-ai-engine.js';

/**
 * A2 service-specific workflow integration tests (backend side).
 * Drives the FULL backend flow — service request → AI Engine service workflow
 * (mocked HTTP contract) → job lifecycle → deliverable → human decisions —
 * including failure handling and tenant isolation.
 */

interface TestFirm {
  app: any;
  adminToken: string;
  companyId: string;
  managerToken: string;
}

async function setupClientAndRequest(
  firm: TestFirm,
  domain: string,
  requestMetadata: Record<string, unknown> = {},
): Promise<{ clientToken: string; clientCompanyId: string; serviceId: string; serviceRequestId: string }> {
  const onboardRes = await request(firm.app)
    .post('/api/clients/onboard')
    .set('Authorization', `Bearer ${firm.adminToken}`)
    .send({
      clientName: `Client ${domain} Pvt Ltd`,
      gstin: '27AABCA1234D1Z5',
      adminName: 'Client Admin',
      adminEmail: `admin-${domain.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 10000)}@client.test`,
      adminPassword: 'ClientPass!123',
    });
  expect(onboardRes.status).toBe(201);
  const clientCompanyId = onboardRes.body.clientCompany.id as string;

  const clientLogin = await request(firm.app).post('/api/v1/auth/login').send({
    email: onboardRes.body.users[0].email,
    password: 'ClientPass!123',
  });
  expect(clientLogin.status).toBe(200);
  const clientToken = clientLogin.body.token as string;

  const catalogRes = await request(firm.app)
    .get('/api/services/catalog')
    .set('Authorization', `Bearer ${clientToken}`);
  expect(catalogRes.status).toBe(200);
  const service = (catalogRes.body.services as Array<{ id: string; serviceDomain: string }>).find(
    (s) => s.serviceDomain === domain,
  );
  expect(service).toBeDefined();

  const subRes = await request(firm.app)
    .post('/api/subscriptions')
    .set('Authorization', `Bearer ${clientToken}`)
    .send({ clientCompanyId, serviceId: service!.id, billingCycle: 'monthly' });
  expect([200, 201]).toContain(subRes.status);

  const createRes = await request(firm.app)
    .post('/api/service-requests')
    .set('Authorization', `Bearer ${clientToken}`)
    .send({
      clientCompanyId,
      serviceId: service!.id,
      title: `${domain} autonomous service run`,
      requestMetadata,
    });
  expect([200, 201]).toContain(createRes.status);

  return { clientToken, clientCompanyId, serviceId: service!.id, serviceRequestId: createRes.body.serviceRequest.id as string };
}

describe('A2 service workflows: backend integration', () => {
  beforeEach(() => {
    resetMockEngine();
  });

  it('executes a TAX_GST service request end-to-end and delivers the engine deliverable', async () => {
    const firm = (await bootstrapCompany('svc-tax')) as unknown as TestFirm;
    const setup = await setupClientAndRequest(firm, 'TAX_GST', { period: '2026-11', lines: [{ taxableValueRupees: 100000, gstRatePercent: 18 }] });

    const submitRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.deliverable).toBeTruthy();
    expect(submitRes.body.deliverable.auditHash).toBeTruthy();
    // TAX_GST is configured requiresExpertSignOff → engine run completes, the
    // deliverable awaits authorized sign-off in the review workbench.
    expect(submitRes.body.serviceRequest.processingStatus).toBe('HUMAN_REVIEW');
    expect(submitRes.body.deliverable.deliveryStatus).toBe('AWAITING_SIGNOFF');
    expect(submitRes.body.execution.engineStatus).toBe('completed');
    expect(submitRes.body.execution.steps.length).toBeGreaterThan(0);

    // Authorized sign-off completes the delivery.
    const signOffRes = await request(firm.app)
      .post(`/api/workbench/deliverables/${setup.serviceRequestId}/decision`)
      .set('Authorization', `Bearer ${firm.managerToken}`)
      .send({ decision: 'approve', notes: 'Verified deterministic GST figures.' });
    expect(signOffRes.status).toBe(200);
    expect(signOffRes.body.deliverable.deliveryStatus).toBe('DELIVERED');

    // Deliverable stored with the engine execution details.
    const { DeliverableReportModel } = await import('../src/models/deliverable-report.model.js');
    const stored = await DeliverableReportModel.findOne({ serviceRequestId: setup.serviceRequestId }).lean();
    expect(stored).toBeTruthy();
    expect((stored as any).domainAssessment.executionId).toBe(submitRes.body.execution.executionId);
  });

  it('pauses for an approval, the client cannot approve, a manager can, and the workflow completes', async () => {
    const firm = (await bootstrapCompany('svc-approval')) as unknown as TestFirm;
    mockEngineState.servicePauseDecision = { code: 'approval', title: 'Mock approval gate' };
    const setup = await setupClientAndRequest(firm, 'ACCOUNTING', { transactions: [{ date: '2026-11-01', description: 'x', amountRupees: 10, direction: 'debit' }] });

    const submitRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.deliverable).toBeNull();
    expect(submitRes.body.serviceRequest.processingStatus).toBe('APPROVAL_PENDING');
    expect(submitRes.body.execution.pendingDecision.decisionId).toBeTruthy();
    const decisionId = submitRes.body.execution.pendingDecision.decisionId as string;

    // The client must NOT be able to approve (staff-only decision).
    const clientDecision = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/decisions/${decisionId}`)
      .set('Authorization', `Bearer ${setup.clientToken}`)
      .send({ action: 'approve' });
    expect(clientDecision.status).toBe(403);

    // Manager approves → engine resumes → job completes with deliverable.
    const managerDecision = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/decisions/${decisionId}`)
      .set('Authorization', `Bearer ${firm.managerToken}`)
      .send({ action: 'approve', comment: 'Approved by manager' });
    expect(managerDecision.status).toBe(200);
    expect(managerDecision.body.engineStatus).toBe('completed');
    // Engine workflow completed; deliverable now awaits expert sign-off (catalog config).
    expect(['HUMAN_REVIEW', 'COMPLETED']).toContain(managerDecision.body.serviceRequest.processingStatus);
    expect(managerDecision.body.deliverable).toBeTruthy();
    expect(mockEngineState.serviceResumeCount).toBe(1);
  });

  it('pauses for missing information, the client provides it, and the workflow completes', async () => {
    const firm = (await bootstrapCompany('svc-clarify')) as unknown as TestFirm;
    mockEngineState.servicePauseDecision = { code: 'clarification', title: 'Mock clarification gate' };
    const setup = await setupClientAndRequest(firm, 'COMPLIANCE', {});

    const submitRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.serviceRequest.processingStatus).toBe('DOCUMENT_PENDING');
    const decisionId = submitRes.body.execution.pendingDecision.decisionId as string;
    const executionId = submitRes.body.execution.executionId as string;

    // Execution detail endpoint exposes the pending decision.
    const detailRes = await request(firm.app)
      .get(`/api/service-requests/${setup.serviceRequestId}/execution`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.execution.executionId).toBe(executionId);
    expect(detailRes.body.execution.pendingDecision.decisionId).toBe(decisionId);

    // Client provides the missing data → workflow resumes → completes.
    const provideRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/decisions/${decisionId}`)
      .set('Authorization', `Bearer ${setup.clientToken}`)
      .send({ action: 'provide', data: { gstin: '27AAAPZ1234C1ZV' } });
    expect(provideRes.status).toBe(200);
    expect(provideRes.body.engineStatus).toBe('completed');
    expect(['HUMAN_REVIEW', 'COMPLETED']).toContain(provideRes.body.serviceRequest.processingStatus);
    expect(provideRes.body.deliverable).toBeTruthy();
  });

  it('marks the job FAILED (no fake success) when the AI engine cannot run the workflow', async () => {
    const firm = (await bootstrapCompany('svc-fail')) as unknown as TestFirm;
    mockEngineState.serviceFailSubmit = true;
    const setup = await setupClientAndRequest(firm, 'INSURANCE', { claimInfo: { policyNumber: 'POL-1' } });

    const submitRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(submitRes.status).toBe(502);
    expect(submitRes.body.error).toBeTruthy();

    const detailRes = await request(firm.app)
      .get(`/api/service-requests/${setup.serviceRequestId}`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(detailRes.body.serviceRequest.processingStatus).toBe('FAILED');
    expect(detailRes.body.serviceRequest.failureReason).toBeTruthy();

    // Retry works after the engine recovers (delivered to expert review per catalog config).
    const retryRes = await request(firm.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(retryRes.status).toBe(200);
    expect(['HUMAN_REVIEW', 'COMPLETED']).toContain(retryRes.body.serviceRequest.processingStatus);
    expect(retryRes.body.deliverable).toBeTruthy();
    expect(retryRes.body.serviceRequest.retryCount).toBe(1);
  });

  it('rejects rejection decisions on running jobs and enforces tenant isolation on decisions', async () => {
    const firmA = (await bootstrapCompany('svc-iso-a')) as unknown as TestFirm;
    const firmB = (await bootstrapCompany('svc-iso-b')) as unknown as TestFirm;
    mockEngineState.servicePauseDecision = { code: 'approval' };
    const setup = await setupClientAndRequest(firmA, 'RECRUITMENT', { roleTitle: 'Engineer', criteria: [{ criterionId: 'c1', label: 'TypeScript', weight: 50 }], candidates: [{ candidateId: 'c1', name: 'A', skills: ['typescript'] }] });

    const submitRes = await request(firmA.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/submit`)
      .set('Authorization', `Bearer ${setup.clientToken}`);
    expect(submitRes.body.serviceRequest.processingStatus).toBe('APPROVAL_PENDING');
    const decisionId = submitRes.body.execution.pendingDecision.decisionId as string;

    // Firm B's manager cannot even see the execution, let alone decide.
    const crossExecution = await request(firmB.app)
      .get(`/api/service-requests/${setup.serviceRequestId}/execution`)
      .set('Authorization', `Bearer ${firmB.adminToken}`);
    expect([403, 404]).toContain(crossExecution.status);

    const crossDecision = await request(firmB.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/decisions/${decisionId}`)
      .set('Authorization', `Bearer ${firmB.adminToken}`)
      .send({ action: 'approve' });
    expect([403, 404]).toContain(crossDecision.status);

    // Firm A's manager rejects → job moves to REQUEST_CHANGES with the reason recorded.
    const rejectRes = await request(firmA.app)
      .post(`/api/service-requests/${setup.serviceRequestId}/decisions/${decisionId}`)
      .set('Authorization', `Bearer ${firmA.managerToken}`)
      .send({ action: 'reject', comment: 'Candidate pool needs rework' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.serviceRequest.processingStatus).toBe('REQUEST_CHANGES');
    expect(rejectRes.body.serviceRequest.changeRequestReason).toContain('rework');
  });
});

describe('FINANCIAL_REPORTING catalog service', () => {
  it('is listed in the catalog and maps to the financial_reporting workflow', async () => {
    const firm = (await bootstrapCompany('svc-finrep')) as unknown as { app: any; adminToken: string };
    const res = await request(firm.app).get('/api/services/catalog').set('Authorization', `Bearer ${firm.adminToken}`);
    expect(res.status).toBe(200);
    const svc = (res.body.services as Array<{ serviceDomain: string }>).find((s) => s.serviceDomain === 'FINANCIAL_REPORTING');
    expect(svc).toBeDefined();
    const { serviceTypeForDomain } = await import('../src/services/service-execution.service.js');
    expect(serviceTypeForDomain('FINANCIAL_REPORTING')).toBe('financial_reporting');
  });
});
