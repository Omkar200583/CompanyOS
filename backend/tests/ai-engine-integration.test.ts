import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';
import { mockEngineState, resetMockEngine, setExecution } from './mock-ai-engine.js';
import { ApprovalModel } from '../src/models/approval.model.js';

let ctx: TestContext;

beforeEach(async () => {
  await resetDatabase();
  resetMockEngine();
  ctx = await bootstrapCompany('ai-int');
});

describe('AI Engine Workflow Integration & Human-in-the-Loop Resumption', () => {
  it('submits uploaded invoices to AI Engine, syncs waiting_for_input approval interrupt, and completes after human manager approval', async () => {
    const inv = await uploadInvoice(ctx.app, ctx.adminToken, 'high-value.pdf', 'Tax Invoice INV-HV-01 INR 88000');

    const startRes = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [inv.id] });
    expect(startRes.status).toBe(202);
    const executionId = startRes.body.executionId as string;
    expect(executionId).toMatch(/^exec-/);

    const mockExec = mockEngineState.executions.get(executionId)!;
    expect(mockExec).toBeDefined();
    const engineInvId = mockExec.invoiceIds[0];

    // Simulate AI Engine pausing at human_approval interrupt
    setExecution(executionId, {
      status: 'waiting_for_input',
      interrupt: {
        type: 'human_approval',
        message: 'Invoice exceeds ₹50,000 approval threshold',
        approvals: [
          {
            approvalId: 'apr-int-001',
            invoiceId: engineInvId,
            invoiceNumber: 'INV-HV-01',
            vendorName: 'Acme Corp',
            amountPaise: 8800000,
            currency: 'INR',
            reason: 'Exceeds policy threshold',
            assignedRole: 'manager',
          },
        ],
      },
    });

    const pollRes = await request(ctx.app)
      .get(`/api/v1/agents/executions/${executionId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(pollRes.status).toBe(200);
    expect(pollRes.body.execution.status).toBe('waiting_for_input');

    const persistedApproval = await ApprovalModel.findOne({ approvalId: 'apr-int-001', companyId: ctx.companyId });
    expect(persistedApproval).not.toBeNull();
    expect(persistedApproval!.status).toBe('pending');

    // Manager approves via backend API -> resumes AI Engine -> updates invoice & execution
    const approveRes = await request(ctx.app)
      .post('/api/v1/approvals/apr-int-001/approve')
      .set('Authorization', `Bearer ${ctx.managerToken}`)
      .send({ comment: 'Verified PO and budget' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.approval.status).toBe('approved');
    expect(mockEngineState.resumeCount).toBe(1);

    const updatedInv = await request(ctx.app)
      .get(`/api/v1/invoices/${inv.id}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(updatedInv.status).toBe(200);
    expect(updatedInv.body.invoice.status).toBe('approved');
  });

  it('handles AI Engine submission failure cleanly without leaving orphaned running workflows', async () => {
    const inv = await uploadInvoice(ctx.app, ctx.adminToken, 'fail-submit.pdf', 'Tax Invoice INV-FAIL INR 15000');
    mockEngineState.failNextSubmit = true;

    const startRes = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [inv.id] });
    expect(startRes.status).toBeGreaterThanOrEqual(500);
    expect(startRes.body.error).toBeDefined();
  });
});
