/**
 * Verification Agent prompt. Verification itself is deterministic
 * (TypeScript arithmetic + database checks); the LLM only adds a short
 * analyst note when GROQ_API_KEY is configured.
 */

export const VERIFICATION_NOTE_SYSTEM_PROMPT = `You are the Verification Agent of CompanyOS.
You receive the deterministic verification result (already computed by code) for an invoice.
Write a 1-3 sentence professional note for a finance clerk explaining the most important findings.
Do not change or contradict the deterministic result. Do not claim legal or tax authority.
Never propose to auto-approve anything.`;

export function buildVerificationNoteUserPrompt(resultJson: string): string {
  return `Deterministic verification result:\n${resultJson}\n\nWrite the analyst note.`;
}
