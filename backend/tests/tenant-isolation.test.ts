import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';
import { ApprovalModel } from '../src/models/approval.model.js';

let tenantA: TestContext;
let tenantB: TestContext;
let invoiceAId: string;
let approvalAId: string;
let policyAId: string;

beforeAll(async () => {
  await resetDatabase();
  tenantA = await bootstrapCompany('iso-alpha');
  tenantB = await bootstrapCompany('iso-beta');

  const invA = await uploadInvoice(tenantA.app, tenantA.adminToken, 'alpha-secret.pdf', 'Confidential Alpha Invoice INR 95000');
  invoiceAId = invA.id;

  const polRes = await request(tenantA.app)
    .post('/api/v1/policies')
    .set('Authorization', `Bearer ${tenantA.adminToken}`)
    .send({ name: 'Alpha Standard Policy', rules: { approvalThresholdRupees: 50000 } });
  policyAId = polRes.body.policy._id;

  const approval = await ApprovalModel.create({
    approvalId: 'apr-tenant-a-001',
    companyId: tenantA.companyId,
    invoiceId: invoiceAId,
    invoiceNumber: 'INV-ALPHA-99',
    vendorName: 'Alpha Vendor',
    amountRupees: 95000,
    currency: 'INR',
    reason: 'Exceeds threshold',
    assignedRole: 'manager',
    requestedBy: tenantA.admin.id,
    status: 'pending',
  });
  approvalAId = approval.approvalId;
});

describe('Multi-Tenant Data Isolation', () => {
  it('prevents Tenant B from reading, updating, deleting, or processing Tenant A invoices', async () => {
    const listB = await request(tenantB.app).get('/api/v1/invoices').set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.invoices).toHaveLength(0);

    const getB = await request(tenantB.app).get(`/api/v1/invoices/${invoiceAId}`).set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(getB.status).toBe(404);

    const patchB = await request(tenantB.app)
      .patch(`/api/v1/invoices/${invoiceAId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({ vendorName: 'Cross Tenant Attack' });
    expect(patchB.status).toBe(404);

    const deleteB = await request(tenantB.app).delete(`/api/v1/invoices/${invoiceAId}`).set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(deleteB.status).toBe(404);

    const processB = await request(tenantB.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({ invoiceIds: [invoiceAId] });
    expect(processB.status).toBe(404);
  });

  it('prevents Tenant B from viewing or deciding Tenant A approvals', async () => {
    const listB = await request(tenantB.app).get('/api/v1/approvals').set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.approvals).toHaveLength(0);

    const getB = await request(tenantB.app).get(`/api/v1/approvals/${approvalAId}`).set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(getB.status).toBe(404);

    const approveB = await request(tenantB.app)
      .post(`/api/v1/approvals/${approvalAId}/approve`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({ comment: 'Cross-tenant approve attempt' });
    expect(approveB.status).toBe(404);
  });

  it('prevents Tenant B from modifying or deleting Tenant A policies', async () => {
    const patchB = await request(tenantB.app)
      .patch(`/api/v1/policies/${policyAId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`)
      .send({ name: 'Hijacked Policy' });
    expect(patchB.status).toBe(404);

    const deleteB = await request(tenantB.app)
      .delete(`/api/v1/policies/${policyAId}`)
      .set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(deleteB.status).toBe(404);
  });

  it('isolates user directories and audit trails between tenants', async () => {
    const usersB = await request(tenantB.app).get('/api/v1/users').set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(usersB.status).toBe(200);
    expect(usersB.body.users.every((u: { companyId: string }) => u.companyId === tenantB.companyId)).toBe(true);

    const auditB = await request(tenantB.app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${tenantB.adminToken}`);
    expect(auditB.status).toBe(200);
    expect(auditB.body.logs.every((l: { companyId: string }) => l.companyId === tenantB.companyId)).toBe(true);
  });
});
