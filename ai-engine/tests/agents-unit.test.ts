import { describe, it, expect } from 'vitest';
import { managerNode } from '../src/agents/manager.agent.js';
import { documentNode } from '../src/agents/document.agent.js';
import { verificationNode } from '../src/agents/verification.agent.js';
import { financeNode } from '../src/agents/finance.agent.js';
import { complianceNode } from '../src/agents/compliance.agent.js';
import { humanReviewNode, humanApprovalNode } from '../src/agents/approval.agent.js';
import { reportingNode, aggregateResult } from '../src/agents/reporting.agent.js';
import { VendorModel } from '../src/models/vendor.model.js';
import { PolicyModel } from '../src/models/policy.model.js';
import { listAuditLogs } from '../src/services/invoice.service.js';
import { makeState, newCompany, uploadInvoices } from './helpers.js';

describe('Specialized AI Agents (All 7 Agents)', () => {
  it('1. Manager Agent: plans invoice_processing, monthly_report, explicit agent, and keyword fallback', async () => {
    const companyId = newCompany();

    const p1 = await managerNode(
      makeState({ executionId: 'e1', workflowType: 'invoice_processing', companyId, userId: 'u1' }),
    );
    expect(p1.plan?.steps).toEqual(['document', 'verification', 'finance', 'compliance', 'reporting']);

    const p2 = await managerNode(
      makeState({ executionId: 'e2', workflowType: 'monthly_report', companyId, userId: 'u1' }),
    );
    expect(p2.plan?.steps).toEqual(['finance', 'reporting']);

    const p3 = await managerNode(
      makeState({
        executionId: 'e3',
        workflowType: 'agent_task',
        companyId,
        userId: 'u1',
        requestedAgent: 'compliance',
      }),
    );
    expect(p3.plan?.steps).toEqual(['compliance', 'reporting']);

    const p4 = await managerNode(
      makeState({
        executionId: 'e4',
        workflowType: 'agent_task',
        companyId,
        userId: 'u1',
        userRequest: 'Check tax totals and GST summary for Q1',
      }),
    );
    expect(p4.plan?.steps).toEqual(['finance']);
  });

  it('2. Document Agent: extracts fields from PDF without hallucinating missing data', async () => {
    const companyId = newCompany();
    const [inv] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const state = makeState({
      executionId: 'e-doc',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [inv.invoiceId],
      plan: { requestType: 'invoice_processing', steps: ['document'], description: '', reasoning: '' },
    });

    const out = await documentNode(state);
    const extracted = out.extractedInvoices![inv.invoiceId];
    expect(extracted).toBeDefined();
    expect(extracted.invoiceNumber).toBeTruthy();
    expect(extracted.grandTotal).toBeGreaterThan(0);
    expect(extracted.extractionMethod).toBe('rules');
  });

  it('3. Verification Agent: validates clean invoice, updates vendor ledger, and catches duplicates', async () => {
    const companyId = newCompany();
    const [inv1, inv2] = await uploadInvoices(companyId, [
      { fileName: 'invoice-a.pdf' },
      { fileName: 'invoice-a.pdf' },
    ]);

    const docState = makeState({
      executionId: 'e-ver',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [inv1.invoiceId, inv2.invoiceId],
      plan: { requestType: 'invoice_processing', steps: ['document', 'verification'], description: '', reasoning: '' },
    });
    const docOut = await documentNode(docState);
    const verOut = await verificationNode({ ...docState, extractedInvoices: docOut.extractedInvoices ?? {} });

    expect(verOut.verificationResults![inv1.invoiceId].status).toBe('valid');
    expect(verOut.verificationResults![inv2.invoiceId].status).toBe('duplicate');
    expect(verOut.duplicateResults![inv2.invoiceId].isDuplicate).toBe(true);

    const vendors = await VendorModel.find({ companyId });
    expect(vendors).toHaveLength(1);
    expect(vendors[0].invoiceCount).toBeGreaterThanOrEqual(1);
  });

  it('4. Finance Agent: aggregates deterministic paise totals and budget status', async () => {
    const companyId = newCompany();
    const [inv] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const base = makeState({
      executionId: 'e-fin',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [inv.invoiceId],
      plan: {
        requestType: 'invoice_processing',
        steps: ['document', 'verification', 'finance'],
        description: '',
        reasoning: '',
      },
    });
    const d = await documentNode(base);
    const v = await verificationNode({ ...base, extractedInvoices: d.extractedInvoices ?? {} });
    const f = await financeNode({
      ...base,
      extractedInvoices: d.extractedInvoices ?? {},
      verificationResults: v.verificationResults ?? {},
    });

    expect(f.financeSummary).toBeDefined();
    expect(f.financeSummary!.totals.grandTotalPaise).toBeGreaterThan(0);
    expect(f.financeSummary!.budget).not.toBeNull();
  });

  it('5. Compliance Agent: flags invoices exceeding policy approvalThresholdPaise and creates approval request', async () => {
    const companyId = newCompany();
    await PolicyModel.create({
      companyId,
      name: 'strict-policy',
      version: 1,
      active: true,
      rules: {
        approvalThresholdPaise: 100000, // ₹1,000.00 in paise so invoice-a triggers approval
        monthlyBudgetPaise: 50000000,
        duplicateWindowDays: 30,
        maxInvoiceAgeDays: 365,
        requiredFields: ['invoiceNumber', 'vendorName', 'grandTotal'],
        blockedVendors: [],
      },
    });

    const [inv] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const base = makeState({
      executionId: 'e-comp',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [inv.invoiceId],
      plan: {
        requestType: 'invoice_processing',
        steps: ['document', 'verification', 'compliance'],
        description: '',
        reasoning: '',
      },
    });
    const d = await documentNode(base);
    const v = await verificationNode({ ...base, extractedInvoices: d.extractedInvoices ?? {} });
    const c = await complianceNode({
      ...base,
      extractedInvoices: d.extractedInvoices ?? {},
      verificationResults: v.verificationResults ?? {},
    });

    expect(c.complianceResults![inv.invoiceId].requiresApproval).toBe(true);
    expect(c.pendingApprovals).toHaveLength(1);
    expect(c.pendingApprovals![0].invoiceId).toBe(inv.invoiceId);
  });

  it('6. Approval Agent: returns no-op when no invoices are flagged or pending approval', async () => {
    const companyId = newCompany();
    const cleanState = makeState({
      executionId: 'e-app-noop',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [],
    });

    expect(await humanReviewNode(cleanState)).toEqual({});
    expect(await humanApprovalNode(cleanState)).toEqual({});
  });

  it('7. Reporting Agent & aggregateResult: builds structured report and tamper-evident audit chain', async () => {
    const companyId = newCompany();
    const [inv] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);
    const base = makeState({
      executionId: 'e-rep',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'u1',
      invoiceIds: [inv.invoiceId],
      plan: {
        requestType: 'invoice_processing',
        steps: ['document', 'verification', 'finance', 'compliance', 'reporting'],
        description: '',
        reasoning: '',
      },
    });
    const d = await documentNode(base);
    const v = await verificationNode({ ...base, extractedInvoices: d.extractedInvoices ?? {} });
    const f = await financeNode({
      ...base,
      extractedInvoices: d.extractedInvoices ?? {},
      verificationResults: v.verificationResults ?? {},
    });
    const c = await complianceNode({
      ...base,
      extractedInvoices: d.extractedInvoices ?? {},
      verificationResults: v.verificationResults ?? {},
    });
    const finalState = {
      ...base,
      extractedInvoices: d.extractedInvoices ?? {},
      verificationResults: v.verificationResults ?? {},
      financeSummary: f.financeSummary ?? null,
      complianceResults: c.complianceResults ?? {},
    };
    const r = await reportingNode(finalState);
    const aggregated = aggregateResult({ ...finalState, report: r.report ?? null }, 'completed');

    expect(aggregated.status).toBe('completed');
    expect(aggregated.extractedCount).toBe(1);
    expect(aggregated.verification.valid).toBe(1);
    expect(aggregated.report).not.toBeNull();

    const logs = await listAuditLogs(companyId);
    expect(logs.length).toBeGreaterThanOrEqual(4);
    const chronological = [...logs].reverse();
    expect(chronological[0].previousHash).toBe('GENESIS');
    for (let i = 1; i < chronological.length; i++) {
      expect(chronological[i].previousHash).toBe(chronological[i - 1].hash);
    }
  });
});
