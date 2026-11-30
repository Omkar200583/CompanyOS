# A2 Service-Specific Autonomous Workflows — Architecture

This document describes the service-workflow execution engine added to the
AI engine (`ai-engine/src/service-workflows/`) and its backend orchestration
(`backend/src/services/service-execution.service.ts`). It is the component
that turns the A2 service catalog into REAL, verifiable, end-to-end AI
execution — not just API routes or agent definitions.

## 1. What it is

Each A2 service (Bookkeeping, Tax Preparation, Compliance, Insurance Claims
Assistance, Hiring & Recruitment, Customer Support, Financial Reporting and
Invoice Processing) is implemented as a **dedicated step-by-step execution
pipeline** with:

- deterministic business logic (integer-paise money math, rule engines,
  classification, reconciliation — the LLM is never used for arithmetic),
- validation and discrepancy detection at every step,
- **human decision pauses** implemented with LangGraph `interrupt()`:
  approvals (staff-only) and clarifications (client answers),
- **persistent step-by-step progress** in MongoDB (`ServiceExecution`) with
  durable, resumable executions (interrupted steps are re-run only when the
  decision arrives; completed steps are never re-executed),
- structured **deliverable generation** (JSON + CSV artifacts with SHA-256
  audit hashes),
- a full **audit trail** (per-step audit events, decision records, error
  records).

## 2. LangGraph integration

Every service definition is compiled into its own LangGraph graph
(`ai-engine/src/service-workflows/runner.ts`):

```text
START → intake → step_0 → step_1 → … → step_n → verify → deliver → END
                     │             ▲
                     └─ decision ──┘   interrupt() — human approval or
                                       client clarification (checkpointer-
                                       persisted and resumable)
```

- `intake` registers the execution plan (the customer-visible workflow plan).
- Each `step_<id>` node runs one real business step, persists its outcome to
  MongoDB and appends to the execution history.
- When a step needs a human decision, the graph routes to the `decision`
  node, which pauses the workflow (`interrupt`). The engine reports
  `waiting_for_input` with a structured decision payload. `POST
  /api/v1/workflows/:id/resume` with `{ type: 'service_decision', action,
  decidedBy, comment?, data? }` applies the decision and continues.
- `verify` re-runs deterministic verification checks (e.g. recomputed totals,
  NOT_FILED package status, tenant-scoped data source). A failed verification
  routes to `fail` — the execution ends `verification_failed` with **no
  deliverables** (never fake success).
- `deliver` generates the final artifacts with content hashes.

The MongoDB LangGraph checkpointer is shared with the existing invoice
pipeline, so all workflows survive process restarts and resume exactly where
they paused.

## 3. The eight service pipelines (real steps)

| Service | Steps (executable, in order) | Human decision points |
| --- | --- | --- |
| **Bookkeeping** (`bookkeeping`) | document_intake → extract_transactions (identification + duplicate detection) → classify_transactions (chart-of-accounts rules) → compute_totals (integer paise) → reconcile (reference / amount+date / amount matching) → detect_discrepancies (duplicates, invalid rows, unbalanced, unmatched, variance) → build_ledger (journal entries) → bookkeeping_report | clarification when inputs missing; reviewer approval when discrepancies exceed the configured threshold |
| **Tax Preparation** (`tax_preparation`) | tax_document_collection → tax_extraction → tax_validation (GSTIN/period/rates) → tax_calculation (deterministic GST calculator) → tax_consistency_check (independent paise recompute) → missing_information_review → tax_package | clarification for missing checklist items; reviewer approval when validation/consistency blockers exist. Package is always `NOT_FILED`; no filing integration exists |
| **Compliance** (`compliance`) | obligation_identification (configured rules only) → compliance_document_collection → rule_engine (document/field/attestation/deadline checks) → compliance_checks → action_items (owners, due dates) → compliance_report | clarification when no rules configured (never invents obligations); reviewer approval for high/critical action items |
| **Insurance Claims** (`insurance_claims`) | claim_intake → evidence_collection → evidence_extraction → claim_assessment (deterministic loss calculator) → missing_information (follow-up tasks) → claim_summary → claim_package → audit_records | clarification for claim details/evidence; reviewer approval for the assessed settlement. Package is always `NOT_SUBMITTED` |
| **Recruitment** (`recruitment`) | role_requirements → job_description → application_collection → candidate_evaluation (job-related criteria only; protected fields stripped and logged) → cost_assessment (recruitment calculator) → candidate_summaries (interview prep) → human_review → interview_scheduling → hiring_report | clarification for role/criteria/applications; reviewer approval of the shortlist. All interview/offer decisions are human |
| **Customer Support** (`customer_support`) | ticket_creation → ticket_classification (deterministic categories/priority) → context_retrieval → knowledge_retrieval (keyword-scored KB) → resolution (auto-resolve / provide information / escalate) → action_execution → escalation → response_delivery (SLA) → ticket_closure (feedback) | escalation approval for billing/urgent/unresolved tickets (billing is never auto-resolved) |
| **Financial Reporting** (`financial_reporting`) | data_retrieval (engine invoice store, tenant-scoped, or provided dataset) → data_validation → financial_calculations (integer paise) → metric_verification (independent recompute) → report_generation | clarification for unsupported report types or missing invoice ids |
| **Invoice Processing** (`invoice_processing`) | delegates to the dedicated invoice LangGraph pipeline (extraction → verification → finance → compliance → approvals → reporting) | existing invoice human review / approval gates |

## 4. Backend orchestration

`backend/src/services/service-execution.service.ts` maps the service-catalog
domain to a service type (`ACCOUNTING→bookkeeping`, `TAX_GST→tax_preparation`,
`COMPLIANCE/LEGAL_DOCUMENTS→compliance`, `INSURANCE→insurance_claims`,
`RECRUITMENT→recruitment`, `CUSTOMER_SUPPORT→customer_support`,
`INVOICE_PROCESSING→invoice_processing`), starts the engine workflow and maps
the engine outcome onto the 14-state job lifecycle via **shortest-valid-path
transitions** (BFS over the transition graph):

- engine `completed` → deliverable built from the engine artifacts →
  `QUALITY_CHECK → DELIVERABLE_READY → COMPLETED`, or `HUMAN_REVIEW` when the
  catalog config requires expert sign-off (`requiresExpertSignOff`).
- engine `waiting_for_input` → approval → `APPROVAL_PENDING` (staff decides);
  clarification → `DOCUMENT_PENDING` + `requestMetadata.pendingInformation`
  (client answers).
- engine `failed` / `timeout` / `verification_failed` → job `FAILED` with the
  engine's failure reason — **no fake success, no deliverable**; the customer
  can retry (`POST /service-requests/:id/submit`), which increments
  `retryCount`.

Decision endpoint: `POST /api/v1/service-requests/:id/decisions/:decisionId`
with role enforcement (approve/reject = staff only; provide/skip = client or
staff). A rejection does NOT resume the engine — the job moves to
`REQUEST_CHANGES` with the reason recorded. Execution progress endpoint:
`GET /api/v1/service-requests/:id/execution` returns the full plan, per-step
status/summaries, decisions, deliverables and verification — this is what the
customer portal renders as live agent progress.

PAYROLL and CLIENT_SUCCESS keep their existing dedicated specialist-agent
orchestration path.

## 5. Data model

`ServiceExecution` (engine database): executionId, firmId, clientCompanyId,
userId, serviceRequestId, serviceType, status, plan, steps[] (per-step outcome,
output, artifacts, warnings, timings), decisions[] (decisionId, code, items,
action, decidedBy, comment, data, timestamps), deliverables[] (kind, name,
contentType, payload, auditHash), verification, errors[], result, retryCount,
timestamps. Indexes on executionId (unique), firmId+serviceType+createdAt,
firmId+status. Every query is firm-scoped (tenant isolation is enforced at the
API boundary and re-checked per request).

## 6. Hard rules encoded in the engine

- The LLM never performs financial arithmetic; calculators are deterministic
  and versioned (`calc.tax_gst.v1`, `calc.insurance.v1`, `calc.recruitment.v1`,
  `calc.accounting.v1`).
- Tax packages always state `NOT_FILED` and require authorized review.
- Insurance packages always state `NOT_SUBMITTED`; settlements need recorded
  human approval.
- Compliance reports only evaluate firm-configured rules and never claim legal
  confirmation.
- Recruitment evaluation strips protected characteristics (age, gender,
  religion, caste, ethnicity, disability, marital status, orientation, …)
  before scoring and logs every stripped field.
- Billing support tickets always escalate to humans; AI never mutates payment
  state.
- Verification failure ⇒ no deliverables, execution `verification_failed`.
