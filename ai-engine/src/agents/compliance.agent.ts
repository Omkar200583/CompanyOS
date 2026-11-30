// ai-engine/src/agents/compliance.agent.ts
import { createTools } from '../tools/index.js';
import { appendAudit } from '../services/invoice.service.js';
import { isLLMConfigured } from '../config/env.js';
import { invokeText } from '../services/llm.service.js';
import { COMPLIANCE_NOTE_SYSTEM_PROMPT, buildComplianceNoteUserPrompt } from '../prompts/compliance.prompt.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';
import type { ComplianceResult } from '../schemas/invoice.schema.js';

export async function complianceNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  if (!state.plan?.steps.includes('compliance')) return {};

  const tools = createTools({ companyId: state.companyId, userId: state.userId, executionId: state.executionId });
  const complianceResults: Record<string, ComplianceResult> = {};
  const pendingApprovals: Array<Record<string, unknown>> = [];
  const errors: CompanyOSUpdate['errors'] = [];

  for (const invoiceId of state.invoiceIds) {
    const check = await tools.checkCompliancePolicy.invoke({ invoiceId });
    if (!check.ok) {
      errors.push({
        node: 'compliance',
        agent: 'compliance',
        message: check.error.message,
        at: new Date().toISOString(),
        invoiceId,
      });
      continue;
    }
    complianceResults[invoiceId] = check.data;

    if (check.data.requiresApproval) {
      const approval = await tools.createApprovalRequest.invoke({
        invoiceId,
        reason: check.data.requiredActions[0] ?? 'Policy threshold exceeded',
      });
      if (!approval.ok) {
        errors.push({
          node: 'compliance',
          agent: 'compliance',
          message: approval.error.message,
          at: new Date().toISOString(),
          invoiceId,
        });
        continue;
      }
      pendingApprovals.push({
        approvalId: approval.data.approvalId,
        invoiceId,
        invoiceNumber: state.extractedInvoices[invoiceId]?.invoiceNumber ?? null,
        amountPaise: approval.data.amountPaise,
        currency: approval.data.currency,
        reason: approval.data.reason,
        assignedRole: approval.data.assignedRole,
      });
    }
  }

  await appendAudit(state.companyId, {
    actorType: 'agent',
    agent: 'compliance',
    actorId: state.userId,
    action: 'compliance.batch_completed',
    resourceType: 'workflow',
    resourceId: state.executionId,
    executionId: state.executionId,
    metadata: {
      checked: Object.keys(complianceResults).length,
      compliant: Object.values(complianceResults).filter((r) => r.compliant).length,
      requiresApproval: pendingApprovals.length,
    },
  });

  let note = '';
  if (isLLMConfigured() && Object.keys(complianceResults).length > 0) {
    const llmNote = await invokeText(
      COMPLIANCE_NOTE_SYSTEM_PROMPT,
      buildComplianceNoteUserPrompt(JSON.stringify(Object.values(complianceResults))),
    );
    if (llmNote) note = ` - ${llmNote}`;
  }

  return {
    complianceResults,
    pendingApprovals,
    errors,
    history: [
      {
        node: 'compliance',
        agent: 'compliance',
        at: new Date().toISOString(),
        summary: `Screened ${Object.keys(complianceResults).length} invoice(s); ${pendingApprovals.length} approval request(s) created${note}`,
        toolsUsed: ['check_compliance_policy', 'create_approval_request'],
      },
    ],
  };
}
