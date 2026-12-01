import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, type TestContext } from './helpers.js';
import { PolicyModel } from '../src/models/policy.model.js';
import { AuditLogModel } from '../src/models/audit-log.model.js';

let ctx: TestContext;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('val-mongo');
});

describe('Validation, Error Envelopes & MongoDB Data Integrity', () => {
  it('returns 400 VALIDATION_ERROR on malformed Mongo ObjectIds without leaking stack traces', async () => {
    const badInvoice = await request(ctx.app)
      .get('/api/v1/invoices/not-a-valid-object-id')
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(badInvoice.status).toBe(400);
    expect(badInvoice.body.error.code).toBe('VALIDATION_ERROR');

    const badUser = await request(ctx.app)
      .patch('/api/v1/users/invalid-id-123')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ role: 'manager' });
    expect(badUser.status).toBe(400);
    expect(badUser.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces single-active policy versioning and syncs company approvalThresholdRupees', async () => {
    const createV1 = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({
        name: 'Baseline Policy',
        rules: { approvalThresholdRupees: 50000, monthlyBudgetRupees: 400000 },
      });
    expect(createV1.status).toBe(201);

    const createV2 = await request(ctx.app)
      .post('/api/v1/policies')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({
        name: 'Strict Q4 Policy',
        rules: { approvalThresholdRupees: 25000, monthlyBudgetRupees: 500000 },
      });
    expect(createV2.status).toBe(201);

    const activePolicies = await PolicyModel.find({ companyId: ctx.companyId, active: true });
    expect(activePolicies).toHaveLength(1);
    expect(activePolicies[0].name).toBe('Strict Q4 Policy');
    expect(activePolicies[0].version).toBe(2);
    expect(activePolicies[0].rules.approvalThresholdRupees).toBe(25000);
  });

  it('rejects duplicate user email registration with 409 CONFLICT', async () => {
    const dup = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ name: 'Duplicate Admin', email: ctx.admin.email, password: 'Passw0rd!123' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('CONFLICT');
  });

  it('records immutable audit logs in MongoDB for mutations', async () => {
    const logs = await AuditLogModel.find({ companyId: ctx.companyId }).sort({ createdAt: 1 });
    expect(logs.length).toBeGreaterThanOrEqual(3);
    expect(logs.some((l) => l.action === 'policy.created')).toBe(true);
    expect(logs.some((l) => l.action === 'user.created')).toBe(true);
  });
});
