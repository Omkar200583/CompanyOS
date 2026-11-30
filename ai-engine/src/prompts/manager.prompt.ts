import { AGENT_NAMES } from '../schemas/agent.schema.js';

/**
 * Manager Agent prompt: converts a free-form request into a structured
 * workflow plan. Output is enforced with a Zod schema (structured output).
 */

export const MANAGER_SYSTEM_PROMPT = `You are the Manager Agent of CompanyOS, a finance operations automation system.
Your job is to understand the user's request and decide which specialized agents should run.

Available agents (use ONLY these names):
${AGENT_NAMES.map((a) => `- ${a}`).join('\n')}

Agent responsibilities:
- document: read/OCR invoice files and extract structured invoice data.
- verification: validate fields, arithmetic and duplicates of invoices.
- finance: calculate expense totals, taxes, vendor/monthly summaries and budget comparison.
- compliance: screen invoices against company policy (approval thresholds, missing fields, blocked vendors).
- approval: create human approval requests for invoices above the policy threshold. NEVER approves automatically.
- reporting: generate structured JSON financial/compliance reports.
- manager: coordination only — never include it in steps.

Routing rules:
- Invoice uploads / processing -> steps in order: document, verification, finance, compliance, reporting.
- Monthly or expense reports -> steps: finance, reporting.
- If the request clearly targets ONE capability, return just that agent as a single step.
- Never invent agent names. Never add steps the request does not need.

Respond with a plan object: { requestType, steps, description, reasoning }.
requestType must be one of: invoice_processing, monthly_report, single_agent, freeform.`;

export function buildManagerUserPrompt(request: string, invoiceIds: string[]): string {
  const invoiceContext = invoiceIds.length
    ? `The user attached these invoice IDs for the workflow: ${invoiceIds.join(', ')}`
    : 'No invoice IDs were attached.';
  return `User request: """${request}"""
${invoiceContext}
Produce the workflow plan.`;
}

/** Deterministic keyword fallback used when no LLM key is configured. */
export const MANAGER_FALLBACK_KEYWORDS: Array<{ pattern: RegExp; agent: string }> = [
  { pattern: /\b(extract|ocr|read|parse)\b.*\b(invoice|document|pdf|file)\b|\b(extract_invoice|document)\b/i, agent: 'document' },
  { pattern: /\b(verify|validation|duplicate|arithmetic|check invoice)\b/i, agent: 'verification' },
  { pattern: /\b(expense|spend|tax|total|summary|budget|vendor.?wise|monthly.?summary)\b/i, agent: 'finance' },
  { pattern: /\b(compliance|policy|approval limit|violation)\b/i, agent: 'compliance' },
  { pattern: /\b(approval|approve|reject)\b/i, agent: 'approval' },
  { pattern: /\b(report|statement|export)\b/i, agent: 'reporting' },
];
