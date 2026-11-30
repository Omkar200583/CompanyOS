import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, TEST_SECRET, newCompany } from './helpers.js';

describe('Error handling and security', () => {
  it('rejects requests without the service secret', async () => {
    const res = await request(app).post('/api/v1/agents/execute').send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a wrong service secret (constant-time check)', async () => {
    const res = await request(app)
      .post('/api/v1/agents/execute')
      .set({ 'x-service-secret': 'wrong-secret-value' })
      .send({});
    expect(res.status).toBe(401);
  });

  it('returns 404 with a structured body for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist').set(auth());
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('validates request bodies with Zod (400 with details)', async () => {
    const res = await request(app)
      .post('/api/v1/workflows/invoice-processing')
      .set(auth())
      .send({ companyId: '' }); // invalid: no userId, no invoices
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  it('returns 404 for unknown workflow executions', async () => {
    const res = await request(app)
      .get(`/api/v1/workflows/does-not-exist?companyId=${newCompany()}`)
      .set(auth());
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('never leaks the service secret or environment in error bodies', async () => {
    const res = await request(app)
      .post('/api/v1/workflows/invoice-processing')
      .set(auth())
      .send({ companyId: 'x', userId: 'y', invoices: [{ fileName: 'a.pdf', mimeType: 'application/pdf', contentBase64: 'garbage!!' }] });
    // Base64 with invalid chars is accepted as a string by Zod; extraction of
    // an empty buffer later fails gracefully. The secret must never appear.
    expect(JSON.stringify(res.body)).not.toContain(TEST_SECRET);
    expect(JSON.stringify(res.body)).not.toContain('GROQ');
  });

  it('exposes health without auth and reports dependency state', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('companyos-ai-engine');
    expect(res.body.dependencies.mongodb).toBe('connected');
    expect(res.body.agents).toBe(10); // 8 agents -> 10 graph nodes (approval agent = review + approval)
    expect(res.body.tools).toBe(12);
  });
});

