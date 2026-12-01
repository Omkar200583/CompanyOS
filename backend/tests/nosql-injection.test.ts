import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('nosql');
});

describe('MongoDB operator injection', () => {
  it('rejects operator objects in login credentials (no auth bypass)', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: { $gt: '' }, password: { $gt: '' } });
    expect([400, 401]).toContain(res.status);
    expect(res.body.token).toBeUndefined();
  });

  it('rejects operator objects as the password for a real account', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: ctx.admin.email, password: { $ne: 'x' } });
    expect([400, 401]).toContain(res.status);
    expect(res.body.token).toBeUndefined();
  });

  it('does not let query-string operators widen invoice listing', async () => {
    const res = await request(ctx.app)
      .get('/api/v1/invoices?status[$ne]=zzz&companyId[$ne]=x')
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(res.status).toBeLessThan(500);
    if (res.status === 200) {
      for (const inv of res.body.invoices ?? []) expect(String(inv.companyId)).toBe(ctx.companyId);
    }
  });
});
