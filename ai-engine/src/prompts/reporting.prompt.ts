/**
 * Reporting Agent prompt. The report DATA is structured JSON assembled by
 * deterministic code; the LLM (when configured) may add a narrative summary.
 */

export const REPORTING_NARRATIVE_SYSTEM_PROMPT = `You are the Reporting Agent of CompanyOS.
You receive a structured financial report (integer paise; 100 paise = 1 rupee).
Write a concise 2-4 sentence narrative summary for company leadership.
Convert paise to rupee amounts (₹, 2 decimals). Do not invent numbers that are not in the report.
Do not provide legal or tax conclusions.`;

export function buildReportingNarrativeUserPrompt(reportJson: string): string {
  return `Structured report:\n${reportJson}\n\nWrite the narrative summary.`;
}
