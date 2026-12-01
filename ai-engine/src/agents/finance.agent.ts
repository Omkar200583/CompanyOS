import { createTools } from '../tools/index.js';
import { appendAudit } from '../services/invoice.service.js';
import { isLLMConfigured } from '../config/env.js';
import { invokeText } from '../services/llm.service.js';
import { FINANCE_NOTE_SYSTEM_PROMPT, buildFinanceNoteUserPrompt } from '../prompts/finance.prompt.js';
import { formatINR } from '../utils/money.js';
import type { CompanyOSState, CompanyOSUpdate } from '../state/graph.state.js';

/**
 * AGENT 4 — FINANCE AGENT
 * Computes totals, taxes, vendor-wise and monthly summaries and budget
 * comparison. All math is decimal-safe (integer paise) TypeScript.
 */
export async function financeNode(state: CompanyOSState): Promise<CompanyOSUpdate> {
  if (!state.plan?.steps.includes('finance')) return {};

  const tools = createTools({ companyId: state.companyId, userId: state.userId, executionId: state.executionId });

  const result = await tools.calculateFinancialSummary.invoke({
    invoiceIds: state.workflowType === 'invoice_processing' ? state.invoiceIds : undefined,
    month: state.month ?? undefined,
    includeBudget: true,
  });

  if (!result.ok) {
    return {
      errors: [
        {
          node: 'finance',
          agent: 'finance',
          message: result.error.message,
          at: new Date().toISOString(),
        },
      ],
    };
  }

  const summary = result.data.summary;
  await appendAudit(state.companyId, {
    actorType: 'agent',
    actorId: state.userId,
    agent: 'finance',
    action: 'finance.summary_recorded',
    resourceType: 'workflow',
    resourceId: state.executionId,
    executionId: state.executionId,
    metadata: {
      invoiceCount: summary.invoiceCount,
      grandTotalPaise: summary.totals.grandTotalPaise,
      withinBudget: summary.budget?.withinBudget ?? null,
    },
  });

  let note = '';
  if (isLLMConfigured()) {
    const llmNote = await invokeText(FINANCE_NOTE_SYSTEM_PROMPT, buildFinanceNoteUserPrompt(JSON.stringify(summary)));
    if (llmNote) note = ` — ${llmNote}`;
  }

  const summaryText = `${summary.invoiceCount} invoice(s), grand total ${formatINR(summary.totals.grandTotalPaise)}, tax ${formatINR(
    summary.totals.totalTaxPaise,
  )}${summary.budget ? `, budget ${summary.budget.withinBudget ? 'within' : 'EXCEEDED'}` : ''}`;

  return {
    financeSummary: summary,
    history: [
      {
        node: 'finance',
        agent: 'finance',
        at: new Date().toISOString(),
        summary: `Finance summary: ${summaryText}${note}`,
        toolsUsed: ['calculate_financial_summary'],
      },
    ],
  };
}
