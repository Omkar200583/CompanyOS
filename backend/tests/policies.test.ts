import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, type TestContext } from './helpers.js';

let ctx: TestContext;
let policyId: string;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('policy-test');
});

describe('POST /api/v1/policies', () => {
  it('creates an active policy with version 1 (admin only)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({
        name: 'Standard expense policy',
        rules: {
          approvalThresholdRupees: 50000,
          monthlyBudgetRupees: 500000,
          duplicateWindowDays: 180,
          blockedVendors: ['Banned Vendor Ltd'],
        },
      });
    expect(response.status).toBe(201);
    expect(response.body.policy.version).toBe(1);
    expect(response.body.policy.active).toBe(true);
    expect(response.body.policy.rules.requiredFields).toContain('invoiceNumber');
    policyId = response.body.policy._id;
  });

  it('forbids managers from creating policies (403)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ name: 'Rogue policy', rules: { approvalThresholdRupees: 999999999 } });
    expect(response.status).toBe(403);
  });

  it('validates policy rules (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ name: 'Bad policy', rules: { approvalThresholdRupees: 'unlimited' } });
    expect(response.status).toBe(400);
  });

  it('keeps company settings in sync with the threshold', async () => {
    const current = await request(ctx.app).get('/api/v1/companies/current').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(current.body.company.settings.approvalThresholdRupees).toBe(50000);
  });
});

describe('GET/PATCH/DELETE /api/v1/policies', () => {
  it('lists policies readable by every member', async () => {
    const response = await request(ctx.app).get('/api/v1/policies').set('Authorization', `Bearer ${ctx.managerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.count).toBe(1);
  });

  it('bumps the version when rules change', async () => {
    const response = await request(ctx.app)
      .patch(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ rules: { approvalThresholdRupees: 40000 } });
    expect(response.status).toBe(200);
    expect(response.body.policy.version).toBe(2);
    expect(response.body.policy.rules.approvalThresholdRupees).toBe(40000);
  });

  it('refuses to delete the active policy (400)', async () => {
    const response = await request(ctx.app)
      .delete(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/deactivate/i);
  });

  it('deactivates then deletes a policy version', async () => {
    const created = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ name: 'Temp policy', rules: { approvalThresholdRupees: 1000 } });
    const tempId = created.body.policy._id as string;
    // Creating the second policy bumped the company threshold to 1000; restore it.
    await request(ctx.app)
      .patch(`/api/v1/companies/current`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ settings: { approvalThresholdRupees: 40000 } });

    const deactivated = await request(ctx.app)
      .patch(`/api/v1/policies/${tempId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ active: false });
    expect(deactivated.body.policy.active).toBe(false);

    const deleted = await request(ctx.app)
      .delete(`/api/v1/policies/${tempId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.deleted).toBe(true);
  });

  it('isolates policies per tenant (404)', async () => {
    const other = await bootstrapCompany('policy-other');
    const response = await request(other.app)
      .patch(`/api/v1/policies/${policyId}`)
      .set('Authorization', `Bearer ${other.adminToken}`)
      .send({ name: 'Hijack' });
    expect(response.status).toBe(404);
  });
});
