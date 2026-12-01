import { createTools } from '../tools/index.js';
import { appendAudit, upsertVendorFromInvoice } from '../services/invoice.service.js';
import { isLLMConfigured } from '../config/env.js';
import { invokeText } from '../services/llm.service.js';
import { VERIFICATION_NOTE_SYSTEM_PROMPT, buildVerificationNoteUserPrompt } from '../prompts/verification.prompt.js';
import { rupeesToPaise } from '../utils/money.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { VerificationResult } from '../schemas/invoice.schema.js';
import type { DuplicateCheckResult } from '../state/graph.types.js';

export async function verificationNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  if (!state.plan?.steps.includes('verification')) return {};

  const tools = createTools({ companyId: state.companyId, userId: state.userId, executionId: state.executionId });
  const verificationResults: Record<string, VerificationResult> = {};
  const duplicateResults: Record<string, DuplicateCheckResult> = {};
  const errors: CompanyOSUpdate['errors'] = [];

  for (const invoiceId of state.invoiceIds) {
    const verifyRes = await tools.verifyInvoice.invoke({ invoiceId });
    if (!verifyRes.ok) {
      errors.push({
        node: 'verification',
        agent: 'verification',
        message: verifyRes.error.message,
        at: new Date().toISOString(),
        invoiceId,
      });
      continue;
    }
    const result: VerificationResult = { ...verifyRes.data };

    const dupRes = await tools.checkDuplicateInvoice.invoke({ invoiceId });
    if (!dupRes.ok) {
      errors.push({
        node: 'verification',
        agent: 'verification',
        message: dupRes.error.message,
        at: new Date().toISOString(),
        invoiceId,
      });
    } else {
      duplicateResults[invoiceId] = {
        isDuplicate: dupRes.data.isDuplicate,
        duplicates: dupRes.data.duplicates,
        warnings: dupRes.data.warnings,
      };
      if (dupRes.data.isDuplicate) {
        result.ok = false;
        result.status = 'duplicate';
        result.duplicates = dupRes.data.duplicates;
        result.issues = [
          ...result.issues,
          {
            field: 'invoiceNumber',
            code: 'DUPLICATE_INVOICE',
            message: `Matches ${dupRes.data.duplicates.length} earlier invoice(s) (same vendor + invoice number or identical file)`,
            severity: 'error',
          },
        ];
      }
    }

    verificationResults[invoiceId] = result;

    // Record verified invoice spend in the company's vendor ledger.
    const extracted = state.extractedInvoices[invoiceId];
    if (result.status === 'valid' && extracted?.vendorName) {
      const amountPaise = rupeesToPaise(extracted.grandTotal) ?? 0;
      await upsertVendorFromInvoice(state.companyId, {
        name: extracted.vendorName,
        gstin: extracted.vendorGstin ?? null,
        amountPaise,
      });
    }
  }

  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'verification',
    action: 'verification.batch_completed',
    resourceType: 'invoice',
    executionId: state.executionId,
    metadata: {
      checked: Object.keys(verificationResults).length,
      valid: Object.values(verificationResults).filter((r) => r.status === 'valid').length,
      invalid: Object.values(verificationResults).filter((r) => r.status === 'invalid').length,
      duplicate: Object.values(verificationResults).filter((r) => r.status === 'duplicate').length,
    },
  });

  let note = '';
  if (isLLMConfigured() && Object.keys(verificationResults).length > 0) {
    const llmNote = await invokeText(
      VERIFICATION_NOTE_SYSTEM_PROMPT,
      buildVerificationNoteUserPrompt(JSON.stringify(Object.values(verificationResults))),
    );
    if (llmNote) note = ` - ${llmNote}`;
  }

  const summary = Object.values(verificationResults)
    .map((r) => `${r.invoiceId.slice(-6)}:${r.status}`)
    .join(', ');

  return {
    verificationResults,
    duplicateResults,
    errors,
    history: [
      {
        node: 'verification',
        agent: 'verification',
        at: new Date().toISOString(),
        summary: `Verified invoices [${summary}]${note}`,
        toolsUsed: ['verify_invoice', 'check_duplicate_invoice'],
      },
    ],
  };
}
