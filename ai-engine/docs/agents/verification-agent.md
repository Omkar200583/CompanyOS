# Verification Agent

Graph node: `verification` (`ai-engine/src/agents/verification.agent.ts`)

## Role

Deterministic quality gate between extraction and finance. **No LLM here** — every check is TypeScript code so results are reproducible and auditable.

## Checks (as implemented)

1. **Required fields** — per the active company policy (`rules.requiredFields`, default: invoiceNumber, vendorName, invoiceDate, grandTotal). Missing → `invalid` with per-field reasons.
2. **Arithmetic** — recomputed in **integer paise**: `subtotal == taxableAmount + cgst + sgst (+ igst when interstate)` and `subtotal + totalTax == grandTotal`. Mismatches → `invalid` (e.g. the `invalid-invoice.pdf` fixture fails here).
3. **GSTIN format** — structural validation of the 15-character code when present.
4. **Date sanity** — parseable `invoiceDate`/`dueDate`, invoice not older than `maxInvoiceAgeDays`.
5. **Duplicate detection** — `check_duplicate_invoice` tool: same `companyId` + vendor name + invoice number inside `duplicateWindowDays`, or identical file checksum. First occurrence passes; the later copy is flagged `duplicate` with a reason ("Matches N earlier invoice(s)…").

## Output

Per-invoice `VerificationResult` merged into `verificationResults[invoiceId]`: `status` (`valid | invalid | duplicate`), `reasons[]`, plus the persisted verification JSON on the invoice document.

## Routing

`graph.conditions.ts → routeAfterVerification`: any flagged invoice → **`human_review`** interrupt (flagged invoices + reasons, e.g. duplicates) — a human decides `continue` or `exclude`; otherwise straight to `finance`.

## Why deterministic matters

An LLM must never be the authority on whether ₹29,500.00 adds up. The agent recomputes every total from line-level values, so a hallucinated or mis-parsed amount is caught mechanically before any financial processing.
