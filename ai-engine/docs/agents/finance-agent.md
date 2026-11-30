# Finance Agent

Graph node: `finance` (`ai-engine/src/agents/finance.agent.ts`, prompt: `src/prompts/finance.prompt.ts`)

## Role

Computes the financial picture from **verified** invoices. Runs only on invoices that passed (or were kept by a human review decision) — duplicates/invalids are excluded.

## Calculations (as implemented)

- **Totals** — grand total, subtotal, taxable amount, total tax — accumulated in **integer paise**; no floating-point drift.
- **Tax split** — CGST / SGST / IGST summary per invoice set.
- **Vendor-wise summary** — grouped spend with invoice counts (feeds `search_vendor` and reports).
- **Monthly summary** — grouped by `invoiceDate` month (feeds the monthly report workflow).
- **Budget comparison** — current-month total vs the policy's `monthlyBudgetRupees`, with a `withinBudget` verdict.
- Excludes invoices in `duplicate | invalid | excluded | rejected | failed` states from the totals.

## Tools used

`calculate_financial_summary` — Zod-validated input (scoped invoice ids + company), structured `{totals, taxSplit, vendorSummary, monthlySummary, budgetCheck}` output, paise fields.

## Output

`financeSummary` (lastWins) in graph state; surfaces in the final result as `report.data.financeSummary` and feeds the Reporting Agent's narrative and the backend's reports.

## Guarantees

- Arithmetic is code, never the LLM ("Do not rely on LLM arithmetic").
- Everything is scoped to the calling company's invoices; cross-tenant data is unreachable.
- Input to finance is always post-verification, post-human-review state.
