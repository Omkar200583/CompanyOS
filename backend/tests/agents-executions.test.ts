import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';
import { mockEngineState, setExecution, resetMockEngine } from './mock-ai-engine.js';

let ctx: TestContext;
let executionId: string;
let invoiceIds: string[];

beforeAll(async () => {
  await resetDatabase();
  resetMockEngine();
  ctx = await bootstrapCompany('agents-test');
  const one = await uploadInvoice(ctx.app, ctx.adminToken, 'agents-1.pdf', 'Tax Invoice AG-1 Vendor Alpha INR 8000');
  const two = await uploadInvoice(ctx.app, ctx.adminToken, 'agents-2.pdf', 'Tax Invoice AG-2 Vendor Beta INR 9500');
  invoiceIds = [one.id, two.id];
  const started = await request(ctx.app)
    .post('/api/v1/invoices/process')
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ invoiceIds });
  executionId = started.body.executionId;
});

describe('GET /api/v1/agents/status', () => {
  it('proxies the AI Engine registry (agents, tools, llm)', async () => {
    const response = await request(ctx.app).get('/api/v1/agents/status').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.agents).toContain('manager');
    expect(response.body.tools).toContain('search_invoices');
    expect(response.body.llm).toBeTypeOf('object');
  });
});

describe('POST /api/v1/agents/execute', () => {
  it('runs an ad-hoc agent task through the AI Engine', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/agents/execute')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ request: 'Summarize expenses for November 2026', agent: 'finance' });
    expect(response.status).toBe(200);
    expect(response.body.execution.status).toBe('completed');
    expect(response.body.execution.result.agent).toBe('finance');
    expect(response.body.execution.workflowType).toBe('agent:finance');
  });

  it('validates the request body (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/agents/execute')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ agent: 'finance' }); // missing request
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects unknown agent names (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/agents/execute')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ request: 'do something', agent: 'unpaid-intern' });
    expect(response.status).toBe(400);
  });

  it('audits agent executions', async () => {
    const audit = await request(ctx.app)
      .get('/api/v1/audit-logs')
      .query({ action: 'agent.executed' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(audit.status).toBe(200);
    expect(audit.body.total).toBe(1);
  });
});

describe('GET /api/v1/agents/executions', () => {
  it('lists the company executions', async () => {
    const response = await request(ctx.app).get('/api/v1/agents/executions').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.count).toBeGreaterThanOrEqual(1);
    expect(response.body.executions.every((e: { companyId: string }) => e.companyId === ctx.companyId)).toBe(true);
  });

  it('hides other tenants executions and returns 404 for foreign ids', async () => {
    const other = await bootstrapCompany('agents-other');
    const response = await request(other.app)
      .get(`/api/v1/agents/executions/${executionId}`)
      .set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.status).toBe(404);
  });
});

describe('POST /api/v1/agents/executions/:id/resume', () => {
  it('only accepts human_review resumes through this endpoint', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/agents/executions/${executionId}/resume`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ type: 'human_approval', decisions: [{ approvalId: 'apr-any', decision: 'approved' }] });
    expect(response.status).toBe(409);
    expect(response.body.error.message).toMatch(/approvals/i);
  });

  it('submits a human review decision (exclude invalid invoices) and completes the workflow', async () => {
    setExecution(executionId, {
      status: 'waiting_for_input',
      interrupt: { type: 'human_review', invoiceIds: mockEngineState.executions.get(executionId)?.invoiceIds ?? [] },
    });

    const response = await request(ctx.app)
      .post(`/api/v1/agents/executions/${executionId}/resume`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ type: 'human_review', action: 'exclude', comment: 'Unreadable scan' });
    expect(response.status).toBe(200);
    expect(response.body.execution.status).toBe('completed');
    expect(mockEngineState.resumeCount).toBe(1);
    expect(response.body.execution.result.reviewDecision.action).toBe('exclude');
  });

  it('validates resume payloads (400)', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/agents/executions/${executionId}/resume`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ type: 'nonsense' });
    expect(response.status).toBe(400);
  });

  it('returns 404 for unknown execution ids', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/agents/executions/exec-does-not-exist/resume')
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ type: 'human_review', action: 'exclude' });
    expect(response.status).toBe(404);
  });
});
