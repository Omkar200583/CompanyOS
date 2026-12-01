# Manager Agent

Graph node: `manager` (`ai-engine/src/agents/manager.agent.ts`, prompt: `src/prompts/manager.prompt.ts`)

## Role

Entry point of every workflow. Understands the request, plans the steps, coordinates the specialist agents and aggregates the final result.

## Responsibilities (as implemented)

- Classifies the request type (`invoice_processing`, `monthly_report`, agent task) — LLM-assisted when Groq is configured, keyword-based deterministic fallback otherwise
- Creates the workflow `plan` (ordered steps) and stores it in graph state (`lastWins` reducer)
- Validates that the referenced invoices exist and belong to the calling company (tenant scope)
- Initializes `invoiceIds`, `errors[]` and history; on completion, `aggregateResult()` (shared with the Reporting Agent) builds the final `CompanyOSResult`
- Handles agent failures: node errors are appended to `state.errors` and surfaced in the execution DTO (`status: failed` + error payload) instead of crashing

## Tools used

`search_invoices`, `create_audit_log` — plus the shared `invoice-extraction` fallback path when delegating.

## Restrictions (hard rules)

- Cannot approve financial requests (approval is a separate human interrupt)
- Cannot bypass compliance: the graph always routes through `compliance`
- Cannot invent invoice information — extraction is the Document Agent's job and missing fields are `null`

## State contributions

`plan` · `invoiceIds` · `errors` · `history[{node:'manager', summary, toolsUsed}]`

## Failure behaviour

A thrown error marks the execution `failed` with `error: {node, agent, message}`; the backend mirrors this as execution `status: failed` and flags affected invoices `failed`.
