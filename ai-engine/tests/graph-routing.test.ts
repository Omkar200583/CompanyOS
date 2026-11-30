import { describe, it, expect } from 'vitest';
import { newCompany, uploadInvoices, startInvoiceProcessing, resumeWorkflowApi, app, auth } from './helpers.js';
import request from 'supertest';

/**
 * The complete 3-invoice CompanyOS workflow (Phase 8 scenario):
 *   A: valid, ₹29,500
 *   B: duplicate of A -> human review
 *   C: ₹75,000 -> manager approval
 */
describe('LangGraph conditional routing with the three-invoice scenario', () => {
  it('routes A->verify, B->human review, C->human approval, then completes with a report', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-b.pdf' },
      { fileName: 'invoice-c.pdf' },
    ]);
    const invoiceIds = uploaded.map((u) => u.invoiceId);

    // 1. First invoke runs manager -> document -> verification and pauses.
    const start = await startInvoiceProcessing(companyId, invoiceIds);
    expect(start.status).toBe(202);
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.workflowType).toBe('invoice_processing');
    expect(start.body.interrupt.type).toBe('human_review');
    const flagged = start.body.interrupt.flaggedInvoices;
    expect(flagged).toHaveLength(1);
    expect(flagged[0].status).toBe('duplicate');
    const duplicateInvoiceId = flagged[0].invoiceId;
    expect(duplicateInvoiceId).toBe(uploaded[1].invoiceId);

    // Execution history is recorded.
    const historyNodes = start.body.history.map((h: { node: string }) => h.node);
    expect(historyNodes).toEqual(['manager', 'document', 'verification']);

    // 2. Human review: exclude the duplicate, resume.
    const afterReview = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_review',
      action: 'exclude',
      invoiceIds: [duplicateInvoiceId],
      reviewedBy: 'reviewer-1',
      comment: 'Duplicate of NS-2026-0042 already processed',
    });
    expect(afterReview.status).toBe(200);
    expect(afterReview.body.status).toBe('waiting_for_input');
    expect(afterReview.body.interrupt.type).toBe('human_approval');
    const approvals = afterReview.body.interrupt.approvals;
    expect(approvals).toHaveLength(1);
    expect(approvals[0].amountPaise).toBe(7_500_000);

    // 3. Manager approves C, workflow resumes to completion.
    const final = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_approval',
      decisions: [{ approvalId: approvals[0].approvalId, decision: 'approved', decidedBy: 'manager-9', comment: 'Approved for payment by finance' }],
    });
    expect(final.status).toBe(200);
    expect(final.body.status).toBe('completed');
    expect(final.body.interrupt).toBeNull();

    const result = final.body.result;
    expect(result.status).toBe('completed');
    expect(result.extractedCount).toBe(3);
    expect(result.verification).toMatchObject({ valid: 2, duplicate: 1, invalid: 0 });
    expect(result.financeSummary.totals.grandTotalPaise).toBe(10_450_000); // A + C
    expect(result.compliance.requiresApproval).toBe(1);
    expect(result.approvals[0]).toMatchObject({ status: 'approved', decidedBy: 'manager-9' });
    expect(result.report.reportId).toBeTruthy();
    expect(result.report.data.reviewDecision.action).toBe('exclude');

    // Full agent execution history, persisted.
    const finalNodes = final.body.history.map((h: { node: string }) => h.node);
    expect(finalNodes).toEqual([
      'manager',
      'document',
      'verification',
      'human_review',
      'finance',
      'compliance',
      'human_approval',
      'reporting',
    ]);

    // 4. Invoice statuses persisted in the engine DB.
    const invoicesRes = await request(app).get(`/api/v1/workflows?companyId=${companyId}`).set(auth());
    expect(invoicesRes.status).toBe(200);
    expect(invoicesRes.body.count).toBe(1);
  }, 180_000);

  it('keeps flagged invoices out of totals when the reviewer says continue', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-b.pdf' },
    ]);
    const start = await startInvoiceProcessing(companyId, uploaded.map((u) => u.invoiceId));
    expect(start.body.status).toBe('waiting_for_input');

    // Reviewer says: continue processing all flagged invoices (keep them flagged).
    const done = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_review',
      action: 'continue',
      reviewedBy: 'reviewer-2',
    });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('completed');
    // B stays flagged (duplicate) and A alone counts: ₹29,500.
    expect(done.body.result.financeSummary.totals.grandTotalPaise).toBe(2_950_000);
    expect(done.body.result.reviewDecision.action).toBe('continue');
  }, 180_000);
});
