# Monthly Reporting Workflow

Entry point: `POST /api/v1/workflows/monthly-report` with `{companyId, userId, month?}` (`invoiceProcessingRequestSchema` sibling `monthlyReportRequestSchema`).

## Steps (as implemented)

1. Receive company + reporting period (`month`, `YYYY-MM`; defaults to the current month).
2. Manager node plans the run and loads the company's invoices via `search_invoices` (tenant-scoped, statuses filtered to billable ones).
3. Verification of statuses — invalid/duplicate/rejected records are excluded from the totals.
4. Finance node computes **monthly totals** (integer paise): grand total, tax split (CGST/SGST/IGST), invoice counts.
5. Vendor grouping — spend per vendor with counts.
6. Budget check — month total vs `rules.monthlyBudgetRupees` → `withinBudget` verdict.
7. `generate_financial_report` builds the `StructuredReport` (`reportType: 'monthly'`, per-month buckets, invoice rows).
8. Reporting node enriches the report and `aggregateResult()` returns the structured output.

The workflow runs synchronously (`wait=true` semantics) — the HTTP response returns the completed execution with `result.report` in one call when it completes within the timeout.

## Source of truth

- All numbers come from the engine's `invoices` collection through tools — **deterministic calculations only**; the LLM (if configured) adds a narrative line, never figures.
- Tax handling respects the extraction: CGST/SGST for intrastate, IGST for interstate; totals are recomputed, not trusted from the document.

## Backend counterpart

The backend mirrors this endpoint (`submitMonthlyReport` → proxied through `POST /api/v1/agents/execute` style flows) and independently computes monthly/expenses/compliance summaries from its own ledger via `GET /api/v1/reports/monthly|expenses|compliance` — paise-exact and persisted in `reports`. The two views share the same status vocabulary (`approved`, `pending_approval`, `duplicate`, …) so reports reconcile with workflow outcomes.
