import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, newCompany, uploadInvoices } from './helpers.js';

describe('Agent execution endpoints', () => {
  it('lists all agents and twelve tools with LLM state', async () => {
    const res = await request(app).get('/api/v1/agents/status').set(auth());
    expect(res.status).toBe(200);
    // 10 graph nodes: the eight agents, with the Approval Agent providing both
    // the human_review and human_approval human-in-the-loop nodes.
    expect(res.body.agents).toHaveLength(10);
    const nodes = res.body.agents.map((a: { node: string }) => a.node);
    for (const expected of ['manager', 'document', 'verification', 'human_review', 'finance', 'compliance', 'human_approval', 'reporting', 'client_success', 'domain_specialist']) {
      expect(nodes).toContain(expected);
    }
    expect(res.body.tools).toHaveLength(12);
    expect(res.body.tools).toContain('extract_invoice_data');
    expect(res.body.tools).toContain('check_duplicate_invoice');
    expect(res.body.llm.configured).toBe(false);
  });

  it('runs a single agent through POST /agents/test', async () => {
    const companyId = newCompany();
    const [invoice] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);

    const res = await request(app)
      .post('/api/v1/agents/test')
      .set(auth())
      .send({ agent: 'document', companyId, userId: 'tester-1', invoiceIds: [invoice.invoiceId] });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
    expect(res.body.workflowType).toBe('agent_task');
    const extracted = res.body.result.report.data.invoices;
    expect(extracted).toHaveLength(1);
    expect(extracted[0].invoiceNumber).toBe('NS-2026-0042');
  }, 60_000);

  it('routes a free-form request via POST /agents/execute (deterministic fallback)', async () => {
    const companyId = newCompany();
    const res = await request(app)
      .post('/api/v1/agents/execute')
      .set(auth())
      .send({ companyId, userId: 'requester-1', request: 'Calculate my total expenses and tax summary for all invoices' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
    // Fallback keyword matching routes this to the finance agent.
    expect(res.body.result.plan.steps).toContain('finance');
  }, 60_000);

  it('rejects unknown agent names', async () => {
    const res = await request(app)
      .post('/api/v1/agents/test')
      .set(auth())
      .send({ agent: 'nonexistent-agent', companyId: newCompany(), userId: 'tester-1', invoiceIds: [] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

