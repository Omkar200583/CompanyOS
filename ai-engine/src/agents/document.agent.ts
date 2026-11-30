import { createTools } from '../tools/index.js';
import { appendAudit } from '../services/invoice.service.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { ExtractedInvoice } from '../schemas/invoice.schema.js';

/**
 * AGENT 2 — DOCUMENT PROCESSING AGENT
 * Reads PDF text layers / OCR for scanned images, extracts invoice fields,
 * normalizes and validates them, and returns structured JSON. Missing
 * information is null — never hallucinated.
 */
export async function documentNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  if (!state.plan?.steps.includes('document')) return {};

  const tools = createTools({ companyId: state.companyId, userId: state.userId, executionId: state.executionId });
  const extracted: Record<string, ExtractedInvoice> = {};
  const errors: CompanyOSUpdate['errors'] = [];
  const toolNames: string[] = ['extract_invoice_data'];

  for (const invoiceId of state.invoiceIds) {
    const result = await tools.extractInvoiceData.invoke({ invoiceId });
    if (!result.ok) {
      errors.push({
        node: 'document',
        agent: 'document',
        message: result.error.message,
        at: new Date().toISOString(),
        invoiceId,
      });
      continue;
    }
    extracted[invoiceId] = result.data.extracted;
  }

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'document',
    action: 'document.batch_extracted',
    resourceType: 'invoice',
    executionId: state.executionId,
    metadata: { requested: state.invoiceIds.length, extracted: Object.keys(extracted).length },
  });

  const warnings = Object.entries(extracted)
    .filter(([, ex]) => ex.warnings.length > 0)
    .map(([id, ex]) => `${id}: ${ex.warnings.join('; ')}`);

  const method = Object.values(extracted)[0]?.extractionMethod ?? 'n/a';
  const summary = `Extracted ${Object.keys(extracted).length} invoice(s) via ${method} extraction${
    warnings.length ? `; warnings: ${warnings.length}` : ''
  }${errors.length ? `; ${errors.length} failure(s)` : ''}`;

  return {
    extractedInvoices: extracted,
    errors,
    history: [
      {
        node: 'document',
        agent: 'document',
        at: new Date().toISOString(),
        summary,
        toolsUsed: toolNames,
      },
    ],
  };
}
