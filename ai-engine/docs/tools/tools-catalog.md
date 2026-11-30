# AI Tools Catalog — the 12 real LangChain tools

Source: `ai-engine/src/tools/*.tool.ts`, registry `src/tools/index.ts` (`TOOL_NAMES`). Every tool is created with LangChain's `tool()` and a **Zod input schema**, returns structured JSON, is scoped to the calling `companyId`, handles its own exceptions, and records significant executions via audit.

## Invoice tools

| # | Tool | File | Purpose |
|---|---|---|---|
| 1 | `search_invoices` | `invoice-search.tool.ts` | query tenant invoices (status/date/vendor filters, pagination) |
| 2 | `get_invoice_details` | `invoice-details.tool.ts` | full record incl. extraction/verification JSON by engine invoice id |
| 3 | `extract_invoice_data` | `invoice-extraction.tool.ts` | PDF text / OCR → normalized invoice fields (missing = null) |

## Verification tools

| # | Tool | File | Purpose |
|---|---|---|---|
| 4 | `verify_invoice` | `invoice-verification.tool.ts` | required fields, paise-exact arithmetic, GSTIN/date checks |
| 5 | `check_duplicate_invoice` | `duplicate-detection.tool.ts` | vendor+number match inside the policy duplicate window, or identical checksum |

## Finance tools

| # | Tool | File | Purpose |
|---|---|---|---|
| 6 | `calculate_financial_summary` | `financial-calculation.tool.ts` | totals, tax split, vendor/monthly summaries, budget check (integer paise) |

## Compliance & approval tools

| # | Tool | File | Purpose |
|---|---|---|---|
| 7 | `check_compliance_policy` | `compliance-check.tool.ts` | screen invoice vs the active policy; violations, warnings, requiresApproval |
| 8 | `create_approval_request` | `approval-request.tool.ts` | persist a manager approval request (approvalId, amountPaise, reason, assignedRole) |
| 9 | `get_approval_status` | `approval-status.tool.ts` | approval ledger lookup by execution / approvalId |

## Reporting, vendor & audit tools

| # | Tool | File | Purpose |
|---|---|---|---|
| 10 | `generate_financial_report` | `report-generation.tool.ts` | structured `StructuredReport` from DB records (invoice_summary / monthly / expenses) |
| 11 | `search_vendor` | `vendor-search.tool.ts` | vendor ledger search (name/GSTIN), spend history |
| 12 | `create_audit_log` | `audit-log.tool.ts` | append agent/human actions to the audit trail |

## Common contract

- **Input**: Zod schema → invalid calls throw before touching the database.
- **Authorization**: every query is filtered by `companyId` from the tool context (`src/tools/context.ts`) — cross-tenant data is unreachable; no tool accepts a client-supplied company id.
- **Output**: JSON-serializable structured objects (DTOs convert paise → rupees where money is exposed).
- **Errors**: caught and returned/thrown as typed errors; a failing tool fails the agent node with a clear message rather than corrupting state.
- **Audit**: significant actions (approvals created, audit entries written, reports generated) are logged with actor type `agent`.

These are real database-backed operations — no hardcoded demo responses anywhere.
