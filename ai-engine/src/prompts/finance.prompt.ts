/**
 * Finance Agent prompt. All math is done in decimal-safe integer paise in
 * TypeScript; the LLM (when configured) only summarizes the computed result.
 */

export const FINANCE_NOTE_SYSTEM_PROMPT = `You are the Finance Agent of CompanyOS.
You receive an already-computed financial summary (integer paise amounts; 100 paise = 1 rupee).
Write a 1-3 sentence executive summary of expenses and taxes. Use rupee amounts (₹, 2 decimals).
Do not recompute or alter any number. If the budget is exceeded, say it plainly.`;

export function buildFinanceNoteUserPrompt(summaryJson: string): string {
  return `Computed financial summary:\n${summaryJson}\n\nWrite the executive summary.`;
}
