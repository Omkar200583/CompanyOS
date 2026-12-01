import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, auth, newCompany, uploadInvoices, startInvoiceProcessing, resumeWorkflowApi } from './helpers.js';

/**
 * Financial calculations & compliance checks run through the real graph:
 * A (₹29,500) + C (₹75,000) are valid; C is above the ₹50,000 approval
 * threshold and must produce a human approval request.
 */
async function processValidInvoices(companyId: string) {
  const uploaded = await uploadInvoices(companyId, [
    { fileName: 'invoice-a.pdf' },
    { fileName: 'invoice-c.pdf' },
  ]);
  const invoiceIds = uploaded.map((u) => u.invoiceId);
  const start = await startInvoiceProcessing(companyId, invoiceIds);
  expect(start.status).toBe(202);
  // No duplicates -> straight to approval pause (C needs approval).
  expect(start.body.status).toBe('waiting_for_input');
  expect(start.body.interrupt.type).toBe('human_approval');
  expect(start.body.interrupt.approvals).toHaveLength(1);
  const approval = start.body.interrupt.approvals[0];
  expect(approval.amountPaise).toBe(7_500_000);

  const done = await resumeWorkflowApi(start.body.executionId, companyId, {
    type: 'human_approval',
    decisions: [{ approvalId: approval.approvalId, decision: 'approved', decidedBy: 'manager-1', comment: 'Within budget' }],
  });
  expect(done.status).toBe(200);
  expect(done.body.status).toBe('completed');
  return { invoiceIds, result: done.body.result, executionId: start.body.executionId };
}

describe('Finance Agent calculations (decimal-safe)', () => {
  it('computes exact totals, tax split and vendor summaries', async () => {
    const companyId = newCompany();
    const { result } = await processValidInvoices(companyId);
    const summary = result.financeSummary;

    expect(summary.invoiceCount).toBe(2);
    expect(summary.totals.grandTotalPaise).toBe(10_450_000); // ₹104,500.00 exactly
    expect(summary.totals.totalTaxPaise).toBe(1_594_068); // 4,500.00 + 11,440.68
    expect(summary.totals.cgstPaise).toBe(225_000); // only invoice A carries CGST
    expect(summary.totals.sgstPaise).toBe(225_000);
    expect(summary.totals.igstPaise).toBe(1_144_068); // only invoice C carries IGST
    expect(summary.totals.subtotalPaise).toBe(8_855_932); // 25,000 + 63,559.32

    const vendors = summary.vendorWise.map((v: { vendorName: string }) => v.vendorName);
    expect(vendors).toContain('Nimbus Supplies Pvt Ltd');
    expect(vendors).toContain('Kaveri Enterprises');
    const kaveri = summary.vendorWise.find((v: { vendorName: string }) => v.vendorName === 'Kaveri Enterprises');
    expect(kaveri.grandTotalPaise).toBe(7_500_000);
    expect(kaveri.invoiceCount).toBe(1);

    expect(summary.monthly).toEqual([{ month: '2026-11', invoiceCount: 2, grandTotalPaise: 10_450_000 }]);
  }, 120_000);

  it('compares spending against the configured monthly budget', async () => {
    const companyId = newCompany();
    const { result } = await processValidInvoices(companyId);
    expect(result.financeSummary.budget).toBeTruthy();
    expect(result.financeSummary.budget.monthlyBudgetPaise).toBe(20_000_000);
    expect(result.financeSummary.budget.spentPaise).toBe(10_450_000);
    expect(result.financeSummary.budget.withinBudget).toBe(true);
  }, 120_000);

  it('excludes duplicate/excluded invoices from expense totals', async () => {
    const companyId = newCompany();
    const uploaded = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-b.pdf' }, // duplicate of A
    ]);
    const start = await startInvoiceProcessing(companyId, uploaded.map((u) => u.invoiceId));
    expect(start.body.status).toBe('waiting_for_input');
    expect(start.body.interrupt.type).toBe('human_review');

    // Reviewer excludes the duplicate B -> only A (₹29,500) remains, which is
    // below the approval threshold, so the workflow completes without further pauses.
    const done = await resumeWorkflowApi(start.body.executionId, companyId, {
      type: 'human_review',
      action: 'exclude',
      invoiceIds: [uploaded[1].invoiceId],
      reviewedBy: 'reviewer-1',
      comment: 'Confirmed duplicate submission',
    });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('completed');
    expect(done.body.result.financeSummary.totals.grandTotalPaise).toBe(2_950_000);
    expect(done.body.result.financeSummary.excludedInvoiceIds).toContain(uploaded[1].invoiceId);
    expect(done.body.result.reviewDecision.action).toBe('exclude');
    expect(done.body.result.reviewDecision.reviewedBy).toBe('reviewer-1');
  }, 120_000);
});

describe('Compliance Agent policy screening', () => {
  it('creates exactly one approval request for the ₹75,000 invoice (₹50,000 policy)', async () => {
    const companyId = newCompany();
    const { result } = await processValidInvoices(companyId);

    expect(result.compliance.requiresApproval).toBe(1);
    expect(result.compliance.compliant).toBe(2); // both valid invoices are policy-compliant
    const approvalEntry = result.approvals[0];
    expect(approvalEntry.status).toBe('approved');
    expect(approvalEntry.decidedBy).toBe('manager-1');
    // Compliance report section carries the decision trail.
    const compliance = result.report.data.compliance as Array<{ requiresApproval: boolean; violations: unknown[] }>;
    expect(compliance.some((c) => c.requiresApproval)).toBe(true);
  }, 120_000);

  it('does not require approval for invoices below the threshold', async () => {
    const companyId = newCompany();
    const [onlyA] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const start = await startInvoiceProcessing(companyId, [onlyA.invoiceId]);
    // ₹29,500 < ₹50,000: no interruptions at all -> completes immediately.
    expect(start.status).toBe(200);
    expect(start.body.status).toBe('completed');
    expect(start.body.interrupt).toBeNull();
    expect(start.body.result.compliance.requiresApproval).toBe(0);
  }, 120_000);

  it('records the compliance disclaimer (no legal/tax certification claims)', async () => {
    const companyId = newCompany();
    const { result } = await processValidInvoices(companyId);
    expect(String(result.report.disclaimer)).toMatch(/not legal/i);
  }, 120_000);
});
