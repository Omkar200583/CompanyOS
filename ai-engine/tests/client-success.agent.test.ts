import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/services/invoice.service.js', () => ({
  appendAudit: vi.fn().mockResolvedValue(undefined),
  listPendingApprovals: vi.fn().mockResolvedValue([]),
}));

import { clientSuccessNode } from '../src/agents/client-success.agent.js';
import { managerNode } from '../src/agents/manager.agent.js';
import { routeAfterManager } from '../src/graph/graph.conditions.js';
import type { CompanyOSState } from '../src/state/graph.state.js';

function makeBaseState(overrides: Partial<CompanyOSState> = {}): CompanyOSState {
  return {
    executionId: 'exec-test-1',
    companyId: 'firm-1',
    userId: 'user-1',
    workflowType: 'agent_task',
    userRequest: 'Assess client engagement readiness',
    requestedAgent: null,
    invoiceIds: [],
    month: null,
    serviceRequestId: 'sr-101',
    clientCompanyId: 'client-202',
    serviceDomain: 'TAX_GST',
    domainPayload: {},
    clientSuccess: null,
    plan: null,
    extractedInvoices: {},
    verificationResults: {},
    duplicateResults: {},
    financeSummary: null,
    complianceResults: {},
    pendingApprovals: [],
    report: null,
    reviewDecision: null,
    approvalDecisions: [],
    history: [],
    errors: [],
    ...overrides,
  };
}

describe('Client Success Agent & Typed Service Domain Routing', () => {
  it('routes typed serviceDomain requests through manager -> client_success deterministically', async () => {
    const state = makeBaseState({ serviceDomain: 'TAX_GST' });
    const planUpdate = await managerNode(state);
    expect(planUpdate.plan?.requestType).toBe('service_engagement');
    expect(planUpdate.plan?.steps).toEqual(['client_success', 'reporting']);
    expect(routeAfterManager(state)).toBe('client_success');
  });

  it('preserves standard invoice_processing routing to document node', () => {
    const invoiceState = makeBaseState({
      workflowType: 'invoice_processing',
      serviceDomain: null,
      requestedAgent: null,
      invoiceIds: ['inv-1'],
    });
    expect(routeAfterManager(invoiceState)).toBe('document');
  });

  it('detects missing required client documents and approaching SLA deadlines', async () => {
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const state = makeBaseState({
      domainPayload: {
        requiredDocumentTypes: ['gstr_2b', 'purchase_register', 'sales_invoices'],
        uploadedDocumentTypes: ['gstr_2b'],
        slaDueAt: soon,
      },
    });

    const result = await clientSuccessNode(state);
    expect(result.clientSuccess?.slaStatus).toBe('approaching_deadline');
    expect(result.clientSuccess?.missingDocuments).toEqual(['purchase_register', 'sales_invoices']);
    expect(result.clientSuccess?.alerts.length).toBe(2);
  });
});
