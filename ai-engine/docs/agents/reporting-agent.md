# Reporting Agent

Graph node: `reporting` (`ai-engine/src/agents/reporting.agent.ts`, prompt: `src/prompts/reporting.prompt.ts`)

## Role

Final node of every workflow. Generates the structured JSON report and aggregates the result the backend (and therefore the API client) receives.

## Report generation (as implemented)

1. `generate_financial_report` tool builds a `StructuredReport`: `reportId`, `reportType` (`invoice_summary | monthly | expenses`), `month`, `invoiceCount`, `data`, `disclaimer`, generated from **database records** (not LLM output).
2. Enriches `data` with workflow evidence:
   - `financeSummary` (paise-safe totals, vendor/monthly summaries, budget check)
   - `compliance[]` per invoice (`compliant`, `requiresApproval`, `violations`, `warnings`, `requiredActions`)
   - `approvals[]` — every human decision applied during the run
   - `pendingApprovals[]` — anything still waiting
   - `reviewDecision` — the human-review outcome (continue/exclude)
3. When Groq is configured, a short **narrative** is added (two or three sentences summarizing totals and decisions) — decoration only; all numbers come from state.
4. Writes the `workflow.report_generated` audit event and returns `{ report, history }` as its node update.

## Final result — `aggregateResult()`

Used by the workflow service on completion; produces the `CompanyOSResult` stored on the execution and returned to the backend:

```
{ workflowType, executionId, companyId, status, invoiceIds, plan,
  extractedCount, verification: {valid, invalid, duplicate, excluded},
  financeSummary, compliance: {compliant, requiresApproval, violations},
  approvals[], report, reviewDecision, approvalDecisions, errors }
```

The backend maps `result.report.data.invoices[]` rows back onto tenant invoices (status + extracted fields) and stores `report` contents in its `reports` collection.

## Guarantees

- Reports are generated **from verified records** — duplicates/invalids that were excluded are not counted in totals.
- Money values are integer paise internally and decimal rupees in DTOs.
- The disclaimer ("not legal or tax certification") ships inside every compliance-bearing report.
