import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('audit-test');
  await uploadInvoice(ctx.app, ctx.adminToken, 'audit-1.pdf', 'Tax Invoice AUD-1 Vendor Gamma INR 900');
  await request(ctx.app).post('/api/v1/agents/execute').set('Authorization', `Bearer ${ctx.adminToken}`).send({
    request: 'Check compliance for all invoices',
    agent: 'compliance',
  });
});

describe('GET /api/v1/audit-logs', () => {
  it('returns the tenant audit trail newest-first', async () => {
    const response = await request(ctx.app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.total).toBeGreaterThanOrEqual(3); // register + company + upload + agent
    const actions = response.body.logs.map((l: { action: string }) => l.action);
    expect(actions).toContain('invoice.uploaded');
    expect(actions).toContain('agent.executed');
    const created = response.body.logs.map((l: { createdAt: string }) => l.createdAt);
    expect(created).toEqual([...created].sort().reverse());
  });

  it('filters by action and resourceType', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/audit-logs')
      .query({ action: 'invoice.uploaded', resourceType: 'invoice' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.logs[0].action).toBe('invoice.uploaded');
    expect(response.body.logs[0].metadata.count).toBe(1);
  });

  it('redacts nothing but never includes password hashes', async () => {
    const response = await request(ctx.app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.text).not.toContain('passwordHash');
    expect(response.text).not.toContain('$2b$');
  });

  it('forbids accountants (admin/manager only)', async () => {
    await request(ctx.app).post('/api/v1/users').set('Authorization', `Bearer ${ctx.adminToken}`).send({
      name: 'Ledger Clerk',
      email: 'audit-test-accountant@example.com',
      password: 'Passw0rd!123',
      role: 'accountant',
    });
    const login = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'audit-test-accountant@example.com',
      password: 'Passw0rd!123',
    });
    const response = await request(ctx.app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${login.body.token}`);
    expect(response.status).toBe(403);
  });

  it('is tenant-scoped', async () => {
    const other = await bootstrapCompany('audit-other');
    const response = await request(other.app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.body.logs.every((l: { companyId: string }) => l.companyId === other.companyId)).toBe(true);
    expect(response.body.logs.some((l: { action: string }) => l.action === 'invoice.uploaded')).toBe(false);
  });
});
