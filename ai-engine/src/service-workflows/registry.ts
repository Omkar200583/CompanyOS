import type { ServiceType, ServiceWorkflowDefinition } from './types.js';
import { bookkeepingWorkflow } from './definitions/bookkeeping.workflow.js';
import { taxPreparationWorkflow } from './definitions/tax.workflow.js';
import { complianceWorkflow } from './definitions/compliance.workflow.js';
import { insuranceClaimsWorkflow } from './definitions/insurance.workflow.js';
import { recruitmentWorkflow } from './definitions/recruitment.workflow.js';
import { customerSupportWorkflow } from './definitions/support.workflow.js';
import { financialReportingWorkflow } from './definitions/financial-reporting.workflow.js';
import { invoiceProcessingWorkflow } from './definitions/invoice-processing.workflow.js';

/**
 * Registry of A2 service-specific autonomous workflows.
 * The orchestrator (backend service-execution service or the engine routes)
 * looks a definition up here and the LangGraph runner executes it step by step
 * with persistence, decision interrupts and deliverable generation.
 */
export const SERVICE_WORKFLOW_REGISTRY: Record<ServiceType, ServiceWorkflowDefinition> = {
  bookkeeping: bookkeepingWorkflow,
  tax_preparation: taxPreparationWorkflow,
  compliance: complianceWorkflow,
  insurance_claims: insuranceClaimsWorkflow,
  recruitment: recruitmentWorkflow,
  customer_support: customerSupportWorkflow,
  financial_reporting: financialReportingWorkflow,
  invoice_processing: invoiceProcessingWorkflow,
};

export function getServiceWorkflow(serviceType: string): ServiceWorkflowDefinition | null {
  return (SERVICE_WORKFLOW_REGISTRY as Record<string, ServiceWorkflowDefinition>)[serviceType] ?? null;
}

export function listServiceWorkflows(): Array<{
  serviceType: string;
  label: string;
  description: string;
  steps: Array<{ id: string; label: string; agent: string; description: string }>;
  requiresHumanSignOff: boolean;
}> {
  return Object.values(SERVICE_WORKFLOW_REGISTRY).map((d) => ({
    serviceType: d.serviceType,
    label: d.label,
    description: d.description,
    steps: d.steps.map((s) => ({ id: s.id, label: s.label, agent: s.agent, description: s.description })),
    requiresHumanSignOff: d.requiresHumanSignOff,
  }));
}

/** Map a backend ServiceDomain (service catalog) to an A2 serviceType. */
export function serviceTypeForDomain(domain: string): ServiceType | null {
  switch (domain) {
    case 'ACCOUNTING':
      return 'bookkeeping';
    case 'TAX_GST':
      return 'tax_preparation';
    case 'COMPLIANCE':
    case 'LEGAL_DOCUMENTS':
      return 'compliance';
    case 'INSURANCE':
      return 'insurance_claims';
    case 'RECRUITMENT':
      return 'recruitment';
    case 'CUSTOMER_SUPPORT':
      return 'customer_support';
    case 'INVOICE_PROCESSING':
      return 'invoice_processing';
    default:
      // PAYROLL and CLIENT_SUCCESS keep their dedicated specialist agents.
      return null;
  }
}
