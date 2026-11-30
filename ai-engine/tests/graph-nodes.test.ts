import { describe, it, expect } from 'vitest';
import { Types } from 'mongoose';
import { managerNode } from '../src/agents/manager.agent.js';
import { documentNode } from '../src/agents/document.agent.js';
import { verificationNode } from '../src/agents/verification.agent.js';
import { financeNode } from '../src/agents/finance.agent.js';
import { complianceNode } from '../src/agents/compliance.agent.js';
import { reportingNode } from '../src/agents/reporting.agent.js';
import { routeAfterVerification, routeAfterCompliance } from '../src/graph/graph.conditions.js';
import { makeState, newCompany, uploadInvoices } from './helpers.js';

describe('LangGraph Nodes, Conditional Edges & Error Resilience', () => {
  it('skips specialized nodes cleanly when not included in state.plan.steps', async () => {
    const companyId = newCompany();
    const state = makeState({
      executionId: 'exec-skip-1',
      workflowType: 'monthly_report',
      companyId,
      userId: 'user-1',
      plan: {
        requestType: 'monthly_report',
        steps: ['finance', 'reporting'],
        description: 'Monthly only',
        reasoning: 'test',
      },
    });

    expect(await documentNode(state)).toEqual({});
    expect(await verificationNode(state)).toEqual({});
    expect(await complianceNode(state)).toEqual({});
  });

  it('records node-level errors without crashing when an invoiceId does not exist', async () => {
    const companyId = newCompany();
    const missingId = new Types.ObjectId().toString();
    const state = makeState({
      executionId: 'exec-missing-1',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'user-1',
      invoiceIds: [missingId],
      plan: {
        requestType: 'invoice_processing',
        steps: ['document', 'verification', 'finance', 'compliance', 'reporting'],
        description: 'Test missing invoice',
        reasoning: 'test',
      },
    });

    const docOut = await documentNode(state);
    expect(docOut.errors).toHaveLength(1);
    expect(docOut.errors![0].node).toBe('document');
    expect(docOut.errors![0].invoiceId).toBe(missingId);

    const verOut = await verificationNode(state);
    expect(verOut.errors).toHaveLength(1);
    expect(verOut.errors![0].node).toBe('verification');

    const compOut = await complianceNode(state);
    expect(compOut.errors).toHaveLength(1);
    expect(compOut.errors![0].node).toBe('compliance');
  });

  it('executes full node sequence (manager -> document -> verification -> finance -> compliance -> reporting) for a clean invoice', async () => {
    const companyId = newCompany();
    const [inv] = await uploadInvoices(companyId, [{ fileName: 'invoice-a.pdf' }]);

    let state = makeState({
      executionId: 'exec-chain-1',
      workflowType: 'invoice_processing',
      companyId,
      userId: 'user-1',
      invoiceIds: [inv.invoiceId],
    });

    const u1 = await managerNode(state);
    state = { ...state, ...u1, history: [...state.history, ...(u1.history ?? [])] };
    expect(state.plan?.steps).toEqual(['document', 'verification', 'finance', 'compliance', 'reporting']);

    const u2 = await documentNode(state);
    state = {
      ...state,
      extractedInvoices: u2.extractedInvoices ?? {},
      errors: [...state.errors, ...(u2.errors ?? [])],
      history: [...state.history, ...(u2.history ?? [])],
    };
    expect(state.extractedInvoices[inv.invoiceId]).toBeDefined();

    const u3 = await verificationNode(state);
    state = {
      ...state,
      verificationResults: u3.verificationResults ?? {},
      duplicateResults: u3.duplicateResults ?? {},
      errors: [...state.errors, ...(u3.errors ?? [])],
      history: [...state.history, ...(u3.history ?? [])],
    };
    expect(state.verificationResults[inv.invoiceId]?.status).toBe('valid');
    expect(routeAfterVerification(state)).toBe('finance');

    const u4 = await financeNode(state);
    state = {
      ...state,
      financeSummary: u4.financeSummary ?? null,
      history: [...state.history, ...(u4.history ?? [])],
    };
    expect(state.financeSummary?.invoiceCount).toBe(1);

    const u5 = await complianceNode(state);
    state = {
      ...state,
      complianceResults: u5.complianceResults ?? {},
      pendingApprovals: u5.pendingApprovals ?? [],
      history: [...state.history, ...(u5.history ?? [])],
    };
    expect(routeAfterCompliance(state)).toBe('reporting');

    const u6 = await reportingNode(state);
    state = {
      ...state,
      report: u6.report ?? null,
      history: [...state.history, ...(u6.history ?? [])],
    };
    expect(state.report).not.toBeNull();
    expect(state.history.map((h) => h.agent)).toEqual([
      'manager',
      'document',
      'verification',
      'finance',
      'compliance',
      'reporting',
    ]);
  });
});
