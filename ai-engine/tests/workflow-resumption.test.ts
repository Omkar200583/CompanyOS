import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, newCompany, uploadInvoices, startInvoiceProcessing, resumeWorkflowApi } from './helpers.js';

/**
 * Job-based execution pattern: start asynchronously, poll the status,
 * then resume the interrupted workflow.
 */
describe('Workflow interruption and resumption (async job pattern)', () => {
  it('starts without waiting, reports waiting_for_input, and resumes to completion', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-c.pdf' },
    ]);

    // 1. Submit the job without waiting.
    const start = await startInvoiceProcessing(companyId, uploaded.map((u) => u.invoiceId), false);
    expect([200, 202]).toContain(start.status);
    expect(start.body.executionId).toBeTruthy();
    const executionId = start.body.executionId;

    // 2. Poll until it pauses for approval (invoice C exceeds the threshold).
    let execution: { status: string; interrupt: { type: string; approvals?: Array<{ approvalId: string }> } | null };
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise((r) => setTimeout(r, 500));
      const poll = await request(app).get(`/api/v1/workflows/${executionId}?companyId=${companyId}`).set(auth());
      expect(poll.status).toBe(200);
      execution = poll.body;
      if (execution.status === 'waiting_for_input' || execution.status === 'completed' || execution.status === 'failed') break;
    }
    expect(execution!.status).toBe('waiting_for_input');
    expect(execution!.interrupt!.type).toBe('human_approval');

    // 3. Resume with the manager's approval decision.
    const approvalId = execution!.interrupt!.approvals![0].approvalId;
    const resume = await resumeWorkflowApi(executionId, companyId, {
      type: 'human_approval',
      decisions: [{ approvalId, decision: 'approved', decidedBy: 'manager-async', comment: 'Approved via async job' }],
    });
    expect(resume.status).toBe(200);
    expect(resume.body.status).toBe('completed');
    expect(resume.body.result.approvals[0]).toMatchObject({ status: 'approved', decidedBy: 'manager-async' });

    // 4. The final result is persisted and retrievable.
    const after = await request(app).get(`/api/v1/workflows/${executionId}?companyId=${companyId}`).set(auth());
    expect(after.body.status).toBe('completed');
    expect(after.body.result.report).toBeTruthy();
  }, 120_000);

  it('rejects resuming an execution that is not waiting for input', async () => {
    const companyId = newCompany();
    const [invoice] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const start = await startInvoiceProcessing(companyId, [invoice.invoiceId]);
    expect(start.body.status).toBe('completed');

    const resume = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_review',
      action: 'continue',
      reviewedBy: 'reviewer-x',
    });
    expect(resume.status).toBe(409);
    expect(resume.body.error.code).toBe('WORKFLOW_STATE');
  }, 60_000);

  it('rejects resume payloads that do not match the pending interrupt type', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }, { fileName: 'invoice-b.pdf' }]);
    const start = await startInvoiceProcessing(companyId, uploaded.map((u) => u.invoiceId));
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.type).toBe('human_review');

    // Send an approval-type resume while the graph waits for a review.
    const wrong = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_approval',
      decisions: [{ approvalId: 'nonexistent', decision: 'approved', decidedBy: 'attacker' }],
    });
    expect(wrong.status).toBe(409);
  }, 60_000);

  it('prevents duplicate workflow executions for the same invoices', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-c.pdf' },
    ]);
    const invoiceIds = uploaded.map((u) => u.invoiceId);
    const first = await startInvoiceProcessing(companyId, invoiceIds, false);
    expect([200, 202]).toContain(first.status);

    const second = await startInvoiceProcessing(companyId, invoiceIds);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
  }, 60_000);
});
