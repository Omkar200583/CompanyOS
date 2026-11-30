# Invoice Processing Workflow (LangGraph)

Graph builder: `ai-engine/src/graph/companyos.graph.ts` (`buildCompanyOSGraph`) — compiled with a **MongoDB checkpointer** (`MongoDBSaver`), so every super-step is durable.

```
START
  |
MANAGER          plan, validate invoices (tenant-scoped)
  |
DOCUMENT         PDF text / OCR -> normalized fields (missing = null)
  |
VERIFICATION     deterministic field + arithmetic + duplicate checks
  |
  +-- duplicate/invalid --> HUMAN_REVIEW   (interrupt; continue | exclude)
  |                              |
  |<-----------------------------+   (excluded invoices dropped)
  |
FINANCE          paise-safe totals, vendor/monthly summaries, budget check
  |
COMPLIANCE       policy screen -> requiresApproval?
  |
  +-- approval required --> HUMAN_APPROVAL (interrupt; manager decision)
  |                              |
  |<-----------------------------+   (approval recorded, ledger updated)
  |
REPORTING        structured report + final result
  |
END
```

## Nodes & routing

- Nodes (`graph.nodes.ts`): `manager`, `document`, `verification`, `human_review`, `finance`, `compliance`, `human_approval`, `reporting` — 8 nodes implementing the 7 agents.
- Conditional edges (`graph.conditions.ts`):
  - `routeAfterVerification(state)` → `'human_review' | 'finance'`
  - `routeAfterCompliance(state)` → `'human_approval' | 'reporting'` (skipped when `approvalDecisions` already exist on resume)

## Workflow state (`src/state/graph.state.ts`)

Typed `Annotation.Root` with explicit reducers:

| Field | Reducer | Meaning |
|---|---|---|
| `invoiceIds` | keep-first | engine invoice ids in this run |
| `plan` | lastWins | Manager's plan |
| `extractedInvoices` | mergeRecord | per-invoice normalized fields |
| `verificationResults` | mergeRecord | valid/invalid/duplicate + reasons |
| `financeSummary` | lastWins | totals, tax split, vendor/monthly, budget |
| `complianceResults` | mergeRecord | per-invoice policy outcomes |
| `reviewDecision` | lastWins | human review (continue/exclude) |
| `approvalDecisions` | appendOnly | human approval decisions |
| `errors` | append | node failures |

## Execution lifecycle

| Stage | API | Status |
|---|---|---|
| Submit | `POST /api/v1/workflows/invoice-processing` (`wait=false`) | `202 queued/running` |
| Pause (review/approval) | `GET /api/v1/workflows/:executionId` | `waiting_for_input` + `interrupt` payload |
| Resume | `POST /api/v1/workflows/:executionId/resume` with `{type, ...}` | runs to next pause or completion |
| Synchronous mode | `?wait=true` / `{wait: true}` | `200 completed` when it fits the timeout |

- **Timeouts**: workflow-level `WORKFLOW_TIMEOUT_MS`, per-LLM-call `LLM_REQUEST_TIMEOUT_MS`; timeouts mark the execution `timeout` and the backend marks invoices `failed`.
- **Failures**: node errors are captured in `errors[]`; execution `failed` with a structured error payload.
- **History**: every node appends `{node, agent, at, summary, toolsUsed}` — full replay in the execution DTO.

## Resumption guarantees

Because checkpoints live in MongoDB, a paused workflow can be resumed **after a restart**. Resume payloads are validated by `schemas/workflow.schema.ts` (`resumeRequestSchema`): review = `{type:'human_review', action:'continue'|'exclude'}`, approval = `{type:'human_approval', decisions:[{approvalId, decision:'approved'|'rejected', decidedBy, comment}]}`. Only pending, matching approvalIds are applied.
