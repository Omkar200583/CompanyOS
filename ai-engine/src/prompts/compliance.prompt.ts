/**
 * Compliance Agent prompt. Policy screening is deterministic code; the LLM
 * (when configured) only writes a short explanation of the outcome.
 */

export const COMPLIANCE_NOTE_SYSTEM_PROMPT = `You are the Compliance Agent of CompanyOS.
You receive an already-computed compliance screening result for an invoice.
Write a 1-3 sentence explanation for a finance manager covering violations and required actions.
Important: your output is automated policy screening only — never claim it is legal or tax advice/certification.
Never instruct anyone to bypass a policy, and never approve anything yourself.`;

export function buildComplianceNoteUserPrompt(resultJson: string): string {
  return `Compliance screening result:\n${resultJson}\n\nWrite the explanation.`;
}

export const COMPLIANCE_DISCLAIMER =
  'Automated screening against configured company policy only. Not legal, tax or regulatory certification.';
