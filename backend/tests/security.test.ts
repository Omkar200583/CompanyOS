import { describe, it, expect, beforeAll, vi } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany } from './helpers.js';
import { getMockEngineUrl } from './mock-ai-engine.js';

let ctx: Awaited<ReturnType<typeof bootstrapCompany>>;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('security-test');
});

describe('HTTP hardening', () => {
  it('sets helmet security headers', async () => {
    const response = await request(ctx.app).get('/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('serves a health endpoint without auth', async () => {
    const response = await request(ctx.app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body.service).toBe('companyos-backend');
  });

  it('returns structured 404s for unknown routes', async () => {
    const response = await request(ctx.app).get('/api/v1/does-not-exist');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toMatch(/not found/i);
  });

  it('rejects oversized JSON bodies (413)', async () => {
    const big = 'x'.repeat(3 * 1024 * 1024); // limit is 2mb
    const response = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'x@example.com', password: big });
    expect([413, 400]).toContain(response.status);
  });

  it('never leaks stack traces in error responses', async () => {
    const response = await request(ctx.app).get('/api/v1/invoices/not-a-valid-objectid').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(400); // malformed ObjectId -> structured CastError
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.text).not.toMatch(/at .*\(/); // no stack frames
  });
});

describe('rate limiting on credential endpoints', () => {
  it('returns 429 after too many login attempts from the same IP', async () => {
    const app = ctx.app;
    let saw429 = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: `ratelimit-${attempt}@example.com`, password: 'WrongPass!123' });
      if (response.status === 429) {
        saw429 = true;
        expect(response.body.error.code).toBe('RATE_LIMITED');
        break;
      }
      expect(response.status).toBe(401);
    }
    expect(saw429).toBe(true);
  });
});

describe('AI Engine isolation', () => {
  it('keeps the AI Engine behind service-to-service auth (mock rejects missing secret)', async () => {
    // The backend's axios client always sends x-service-secret; the mock
    // engine rejects unauthenticated calls, so a 200 here proves the header
    // is present and valid.
    const response = await request(ctx.app).get('/api/v1/agents/status').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.agents.length).toBeGreaterThan(0);
  });

  it('masks AI Engine failures as structured 502s', async () => {
    // Re-evaluate the service modules with a dead engine URL to simulate an
    // outage (the axios client captures AI_ENGINE_URL at module init).
    const originalUrl = process.env.AI_ENGINE_URL;
    vi.resetModules();
    process.env.AI_ENGINE_URL = 'http://127.0.0.1:59999';
    const { createApp } = await import('../src/app.js');
    const deadApp = createApp();
    const register = await request(deadApp).post('/api/v1/auth/register').send({
      name: 'Outage Tester',
      email: 'security-outage@example.com',
      password: 'Passw0rd!123',
    });
    await request(deadApp).post('/api/v1/companies').set('Authorization', `Bearer ${register.body.token}`).send({ name: 'Outage Ltd' });
    const response = await request(deadApp).get('/api/v1/agents/status').set('Authorization', `Bearer ${register.body.token}`);
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('BAD_GATEWAY');
    expect(response.body.error.message).toMatch(/unreachable/i);
    // Restore for any later tests in this file (new registries re-read env).
    process.env.AI_ENGINE_URL = originalUrl ?? getMockEngineUrl();
    vi.resetModules();
  });
});
