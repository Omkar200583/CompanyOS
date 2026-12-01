import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany } from './helpers.js';

let firmA: Awaited<ReturnType<typeof bootstrapCompany>>;
let firmB: Awaited<ReturnType<typeof bootstrapCompany>>;
let clientACompanyId: string;
let clientAUserToken: string;

beforeAll(async () => {
  await resetDatabase();
  firmA = await bootstrapCompany('dept-firm-a');
  firmB = await bootstrapCompany('dept-firm-b');

  const onboardRes = await request(firmA.app)
    .post('/api/v1/clients/onboard')
    .set('Authorization', `Bearer ${firmA.adminToken}`)
    .send({
      clientName: 'Acme Client Ltd',
      gstin: '27AABCA1234F1Z5',
      adminName: 'Acme Client Admin',
      adminEmail: 'acme-admin@example.com',
      adminPassword: 'Passw0rd!123',
    });

  if (onboardRes.status !== 201) {
    throw new Error(`Client onboard failed (${onboardRes.status}): ${JSON.stringify(onboardRes.body)}`);
  }

  clientACompanyId =
    onboardRes.body?.client?.id ??
    onboardRes.body?.client?._id ??
    onboardRes.body?.clientCompany?.id ??
    onboardRes.body?.clientCompany?._id ??
    onboardRes.body?.clientCompanyId;

  if (!clientACompanyId) {
    throw new Error(`Could not resolve clientACompanyId from onboard response: ${JSON.stringify(onboardRes.body)}`);
  }

  const loginRes = await request(firmA.app)
    .post('/api/v1/auth/login')
    .send({
      email: 'acme-admin@example.com',
      password: 'Passw0rd!123',
    });

  if (loginRes.status !== 200) {
    throw new Error(`Client admin login failed (${loginRes.status}): ${JSON.stringify(loginRes.body)}`);
  }

  clientAUserToken = loginRes.body.token;
});

describe('/api/v1/departments workflow & tenant isolation', () => {
  it('lists departments and creates/resolves an approval-gated tax case', async () => {
    const listRes = await request(firmA.app)
      .get('/api/v1/departments')
      .set('Authorization', `Bearer ${firmA.adminToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.ok).toBe(true);
    expect(Array.isArray(listRes.body.departments)).toBe(true);

    const createRes = await request(firmA.app)
      .post('/api/v1/departments/cases')
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        clientCompanyId: clientACompanyId,
        department: 'TAX_OPERATIONS',
        title: 'Q3 GST Reconciliation Review',
        summary: 'Verify GSTR-2B vs purchase register before filing.',
        priority: 'high',
        amountPaise: 2500000,
      });

    if (createRes.status !== 201) {
      throw new Error(`Create case failed (${createRes.status}, clientId=${clientACompanyId}): ${JSON.stringify(createRes.body)}`);
    }

    expect(createRes.body.ok).toBe(true);
    expect(createRes.body.case.status).toBe('PENDING_APPROVAL');
    expect(createRes.body.case.requiresHumanApproval).toBe(true);

    const caseId = createRes.body.case._id;

    const resolveRes = await request(firmA.app)
      .patch(`/api/v1/departments/cases/${caseId}/resolve`)
      .set('Authorization', `Bearer ${firmA.adminToken}`)
      .send({
        decision: 'APPROVED',
        resolutionNotes: 'GST reconciliation signed off by firm admin.',
      });

    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.case.status).toBe('APPROVED');
    expect(resolveRes.body.case.approvedBy).toBeTruthy();
  });

  it('enforces firm & client tenant isolation across Firm B and Client A', async () => {
    const firmBList = await request(firmB.app)
      .get('/api/v1/departments')
      .set('Authorization', `Bearer ${firmB.adminToken}`);

    expect(firmBList.status).toBe(200);
    expect(firmBList.body.cases).toHaveLength(0);

    const clientList = await request(firmA.app)
      .get('/api/v1/departments')
      .set('Authorization', `Bearer ${clientAUserToken}`);

    expect(clientList.status).toBe(200);
    expect(Array.isArray(clientList.body.cases)).toBe(true);
    expect(clientList.body.cases.length).toBeGreaterThan(0);
    for (const item of clientList.body.cases) {
      expect(item.clientCompanyId).toBe(clientACompanyId);
    }
  });
});