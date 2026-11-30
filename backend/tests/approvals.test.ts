import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';
import { mockEngineState, setExecution, type MockExecution } from './mock-ai-engine.js';

let ctx: TestContext;
let executionId: string;
let engineInvoiceId: string;
let approvalId: string;
let invoiceIds: string[];

/**
 * Drives the mock engine into a human_approval interrupt and syncs it via
 * GET /agents/executions/:id, mirroring the real Approval Agent behavior.
 */
async function createPendingApproval(context: TestContext, approvalSuffix: string): Promise<string> {
  const start = await request(context.app)
    .post('/api/v1/invoices/process')
    .set('Authorization', `Bearer ${context.adminToken}`)
    .send({ invoiceIds: [await latestInvoiceId(context)] });
  const execId = start.body.executionId as string;
  const engineIds = (mockEngineState.executions.get(execId) as MockExecution).invoiceIds;
  const aprId = `apr-${approvalSuffix}`;
  setExecution(execId, {
    status: 'waiting_for_input',
    interrupt: {
      type: 'human_approval',
      approvals: [
        {
          approvalId: aprId,
          invoiceId: engineIds[0],
          invoiceNumber: 'INV-APR-1',
          vendorName: 'Heavy Machinery Ltd',
          amountPaise: 75_000_00,
          currency: 'INR',
          reason: 'Invoice exceeds the 50000 rupee approval threshold',
          assignedRole: 'manager',
        },
      ],
    },
  });
  const sync = await request(context.app).get(`/api/v1/agents/executions/${execId}`).set('Authorization', `Bearer ${context.adminToken}`);
  expect(sync.status).toBe(200);
  expect(sync.body.execution.status).toBe('waiting_for_input');
  return execId;
}

async function latestInvoiceId(context: TestContext): Promise<string> {
  const uploaded = await uploadInvoice(context.app, context.adminToken, `approval-${Math.random().toString(36).slice(2)}.pdf`, 'Tax Invoice Heavy Machinery INR 75000');
  return uploaded.id;
}

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('approval-test');
  const one = await uploadInvoice(ctx.app, ctx.adminToken, 'approval-1.pdf', 'Tax Invoice Heavy Machinery INR 75000');
  const two = await uploadInvoice(ctx.app, ctx.adminToken, 'approval-2.pdf', 'Tax Invoice Office Supplies INR 3500');
  invoiceIds = [one.id, two.id];

  const start = await request(ctx.app)
    .post('/api/v1/invoices/process')
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ invoiceIds });
  executionId = start.body.executionId;
  engineInvoiceId = (mockEngineState.executions.get(executionId) as MockExecution).invoiceIds[0];
  approvalId = 'apr-manager-001';

  setExecution(executionId, {
    status: 'waiting_for_input',
    interrupt: {
      type: 'human_approval',
      approvals: [
        {
          approvalId,
          invoiceId: engineInvoiceId,
          invoiceNumber: 'INV-HM-75000',
          vendorName: 'Heavy Machinery Ltd',
          amountPaise: 75_000_00,
          currency: 'INR',
          reason: 'Invoice exceeds the 50000 rupee approval threshold',
          assignedRole: 'manager',
        },
      ],
    },
  });

  const sync = await request(ctx.app).get(`/api/v1/agents/executions/${executionId}`).set('Authorization', `Bearer ${ctx.adminToken}`);
  expect(sync.body.execution.status).toBe('waiting_for_input');
});

describe('approval mirroring from the AI Engine', () => {
  it('mirrors the interrupt into local approval records (400 GET list)', async () => {
    const list = await request(ctx.app).get('/api/v1/approvals').query({ status: 'pending' }).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.count).toBe(1);
    const approval = list.body.approvals[0];
    expect(approval.approvalId).toBe(approvalId);
    expect(approval.amountRupees).toBe(75000);
    expect(approval.workflowExecutionId).toBe(executionId);
    expect(approval.assignedRole).toBe('manager');
  });

  it('flips the source invoice to pending_approval', async () => {
    const response = await request(ctx.app).get(`/api/v1/invoices/${invoiceIds[0]}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.body.invoice.status).toBe('pending_approval');
  });

  it('returns 404 for foreign approval ids', async () => {
    const other = await bootstrapCompany('approval-other');
    const response = await request(other.app).get(`/api/v1/approvals/${approvalId}`).set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.status).toBe(404);
  });
});

describe('POST /api/v1/approvals/:id/approve', () => {
  it('rejects accountants (role below manager)', async () => {
    const created = await request(ctx.app).post('/api/v1/users').set('Authorization', `Bearer ${ctx.adminToken}`).send({
      name: 'Account Person',
      email: 'approval-test-accountant@example.com',
      password: 'Passw0rd!123',
      role: 'accountant',
    });
    expect(created.status).toBe(201);
    const login = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'approval-test-accountant@example.com',
      password: 'Passw0rd!123',
    });
    const response = await request(ctx.app)
      .post(`/api/v1/approvals/${approvalId}/approve`)
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ comment: 'I am not authorized' });
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/manager or admin/i);
  });

  it('the manager approves; workflow resumes and completes', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/approvals/${approvalId}/approve`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ comment: 'Verified against PO' });
    expect(response.status).toBe(200);
    expect(response.body.approval.status).toBe('approved');
    expect(response.body.approval.decidedBy).toBe(ctx.manager.id);
    expect(response.body.execution.status).toBe('completed');
    expect(mockEngineState.resumeCount).toBe(1);

    // Invoice status synced from the completed workflow result.
    const invoice = await request(ctx.app).get(`/api/v1/invoices/${invoiceIds[0]}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(invoice.body.invoice.status).toBe('approved');

    // Local approval mirror updated from the engine result too.
    const detail = await request(ctx.app).get(`/api/v1/approvals/${approvalId}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(detail.body.approval.status).toBe('approved');

    // Vendor ledger updated from approved invoices.
    const audit = await request(ctx.app)
      .get('/api/v1/audit-logs')
      .query({ action: 'approval.human_approved' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(audit.body.total).toBe(1);
    expect(audit.body.logs[0].metadata.amountRupees).toBe(75000);
  });

  it('refuses to decide an already decided approval (400)', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/approvals/${approvalId}/approve`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({});
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/already approved/i);
  });
});

describe('POST /api/v1/approvals/:id/reject', () => {
  it('records a manager rejection and resumes the workflow', async () => {
    const execId = await createPendingApproval(ctx, 'reject-001');
    const list = await request(ctx.app).get('/api/v1/approvals').query({ status: 'pending' }).set('Authorization', `Bearer ${ctx.adminToken}`);
    const pendingId = list.body.approvals[0].approvalId as string;

    const response = await request(ctx.app)
      .post(`/api/v1/approvals/${pendingId}/reject`)
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ comment: 'Duplicate charge, do not pay' });
    expect(response.status).toBe(200);
    expect(response.body.approval.status).toBe('rejected');
    expect(response.body.execution.status).toBe('completed');
    expect(mockEngineState.resumeCount).toBe(2);

    const audit = await request(ctx.app)
      .get('/api/v1/audit-logs')
      .query({ action: 'approval.human_rejected' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(audit.body.total).toBe(1);
    expect(execId).toBeTypeOf('string');
  });
});
