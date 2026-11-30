import type { ServiceWorkflowDefinition, ServiceStepContext, ServiceStepResult } from '../types.js';
import { evaluateChecklist } from '../helpers/checklist.js';

/**
 * SERVICE 8 — INVOICE PROCESSING (registry entry).
 *
 * Invoice processing already has a dedicated, battle-tested LangGraph pipeline
 * (manager → document → verification → finance → compliance → approvals →
 * reporting) in src/graph + src/services/workflow.service.ts. This registry
 * entry does NOT duplicate it: it validates the service-request shape and
 * instructs the orchestrator to run the dedicated invoice pipeline (the runner
 * detects serviceType 'invoice_processing' and delegates to
 * startInvoiceProcessing). Keeping one authoritative invoice implementation
 * avoids two divergent code paths.
 */

export const invoiceProcessingWorkflow: ServiceWorkflowDefinition = {
  serviceType: 'invoice_processing',
  domain: 'INVOICE_PROCESSING',
  label: 'Invoice Processing',
  description: 'Invoice processing (delegates to the dedicated invoice LangGraph pipeline: extraction, validation, duplicates, finance, compliance, approvals, reporting).',
  requiredInputFields: ['invoiceIds'],
  requiredDocumentTypes: [],
  requiresHumanSignOff: false,

  // The runner short-circuits this definition; steps are documented for the
  // execution plan shown to customers.
  steps: [
    { id: 'delegate_invoice_pipeline', label: 'Invoice Pipeline', agent: 'manager', description: 'Run the dedicated invoice-processing graph (extraction → verification → finance → compliance → approvals → reporting).', run: async (): Promise<ServiceStepResult> => ({ status: 'completed', summary: 'Delegated to the dedicated invoice-processing pipeline.', output: {} }) },
  ],

  verify(ctx) {
    const checklist = evaluateChecklist(ctx.input, ctx.documents, ['invoiceIds'], []);
    return {
      passed: checklist.missingFields.length === 0,
      checks: [
        { check: 'invoice_ids_provided', passed: checklist.missingFields.length === 0, details: 'invoiceIds are required to run the dedicated invoice pipeline.' },
      ],
      verifiedAt: ctx.now.toISOString(),
    };
  },

  async buildDeliverables(ctx) {
    const pipelineResult = (ctx.stepOutputs.delegate_invoice_pipeline?.output as { invoiceResult?: Record<string, unknown> } | undefined)?.invoiceResult ?? {};
    return [{ kind: 'report', name: 'invoice-processing-result.json', contentType: 'application/json' as const, payload: pipelineResult }];
  },
};
