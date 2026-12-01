# A2 Implementation Report — Service-Specific Autonomous Workflows

Date: 2026-11-29 · Scope: the actual `CompanyOS-A2-fixed.zip` source. This
round closes the audit finding *"the project is not yet verified to execute
all A2 services autonomously — the shared graph routes work through generic
agent nodes, but eight separate end-to-end service workflows are missing."*

## 1. What was found (audit of the uploaded ZIP)

- Frontend, backend, authentication, MongoDB models, role portals, invoice
  pipeline, approvals, payments and reporting were **preserved as-is** (no
  rebuild).
- The previous round's flow (`executeServiceRequestWorkflow`) called a SINGLE
  agent (`POST /agents/execute`) per service request and wrapped the response
  in a generic deliverable — i.e. service-specific autonomy was missing.
- Several service routes returned mock-flavoured data (e.g. hard-coded
  "AI Resume Match: 90%"). These remain as department dashboards, but the
  authoritative execution path is now the service workflow engine described
  below.

## 2. What was implemented (this round)

### 2.1 AI engine — `ai-engine/src/service-workflows/` (new package)

- `types.ts` — workflow/step/decision/deliverable/verification contracts.
- `service-execution.model.ts` — MongoDB persistence of every execution:
  plan, per-step outcomes, decision records, deliverables (with SHA-256 audit
  hashes), verification results, errors, retry counts. Firm-scoped with
  indexes; tenant isolation enforced at every read.
- `helpers/` — deterministic engines:
  - `classification.ts`: chart-of-accounts classifier (14 category rule
    groups), content-hash duplicate detection, integer-paise totals, and a
    3-pass reconciliation engine (exact reference → amount+date → amount).
  - `rules.ts`: compliance rule engine (document/field/attestation/deadline
    checks) over firm-configured rules only, with action-item derivation.
  - `scoring.ts`: transparent job-related candidate evaluation with
    **protected-characteristic stripping** (age/gender/religion/caste/
    ethnicity/disability/marital status/orientation — stripped and logged,
    never scored).
  - `kb.ts`: deterministic ticket classification, priority rules, keyword
    knowledge matching, and a resolution planner (billing/urgent tickets
    ALWAYS escalate to humans).
  - `checklist.ts`: input-field/document checklist validation shared by all
    services.
- `definitions/` — **eight real service pipelines** (bookkeeping 8 steps,
  tax preparation 7, compliance 6, insurance claims 8, recruitment 9,
  customer support 9, financial reporting 5, invoice-processing delegation).
  Every money figure is integer-paise deterministic; every artifact carries
  hard disclaimers (tax `NOT_FILED`, insurance `NOT_SUBMITTED`, compliance
  "not legal confirmation", hiring "human decisions only").
- `runner.ts` — LangGraph graph builder compiling each definition into
  `intake → step_0…n → verify → deliver → END` with an `interrupt()`-based
  `decision` node for approvals/clarifications; shared MongoDB checkpointer
  makes paused workflows durable and resumable. Verification failure routes
  to `fail` — no deliverables are generated (no fake success).

### 2.2 AI engine — routes & service layer

- `POST /api/v1/workflows/service` — start a service workflow
  (`wait=true` for synchronous runs).
- `GET /api/v1/workflows/service/:executionId` — full execution detail
  (plan, steps, decisions, deliverables, verification, errors).
- `GET /api/v1/workflows/services` — catalog of the 8 definitions + steps.
- `resumeRequestSchema` extended with `service_decision`
  (approve/reject/provide/skip); resume dispatches by `graphKind`
  (`companyos` vs `service`) recorded on the execution record.

### 2.3 Backend orchestration

- `services/service-execution.service.ts` (new) — domain→serviceType mapping,
  engine submission, outcome mapping onto the 14-state job lifecycle via
  **BFS shortest-valid-path transitions**, deliverable construction from
  engine artifacts, notifications, audits.
  - engine `completed` → `QUALITY_CHECK → DELIVERABLE_READY → COMPLETED`
    (or `HUMAN_REVIEW` when the catalog requires expert sign-off);
  - engine `waiting_for_input` → approval → `APPROVAL_PENDING` /
    clarification → `DOCUMENT_PENDING` with `requestMetadata.pendingInformation`;
  - engine `failed`/`timeout`/`verification_failed` → job `FAILED` with the
    real failure reason; retry (`POST /service-requests/:id/submit`)
    increments `retryCount`.
- `client-portal.routes.ts` — submit path now runs the service workflow for
  the eight mapped domains (legacy single-agent path retained for PAYROLL /
  CLIENT_SUCCESS); new endpoints:
  - `GET /service-requests/:id/execution` — live step-by-step progress;
  - `POST /service-requests/:id/decisions/:decisionId` — human decisions with
    role enforcement (approve/reject = staff; provide/skip = client or staff);
    a **rejection does not resume the engine** — the job moves to
    `REQUEST_CHANGES` with the reason recorded.
- `GET /workflows/service-executions` (staff-only) — firm-wide monitoring of
  service executions incl. failed/paused, for the admin workbench.
- `mock-ai-engine.ts` (tests) — mirrors the new engine contract, including
  pause/resume simulation controls.

### 2.4 Frontend

- Customer request-tracking page renders **AI execution progress**: per-step
  status/agent/summary/warnings, pending approval/clarification call-to-action,
  engine deliverables with audit hashes and the verification verdict.
- All prior portals, guards and flows unchanged.

## 3. Human-in-the-loop guarantees (verified by tests)

- Approvals pause the workflow (`waiting_for_input`, structured decision
  payload) and never auto-approve.
- Clarifications request exactly the missing fields/documents; client answers
  merge into the workflow input and the requesting step re-runs.
- Client accounts get 403 on approval decisions; staff roles pass.
- Invalid decision actions fail the execution loudly (500/failed) — no
  silent guessing.
- Reviewer rejection → `REQUEST_CHANGES`; the engine execution stays paused
  with the decision recorded for the audit trail.

## 4. Tests actually executed this round (all green)

| Suite | Result |
|---|---|
| AI engine `vitest run` | **100 passed + 2 skipped (OCR)** / 19 files — includes the new `service-workflows.test.ts` (**18 tests**): bookkeeping E2E + approval/clarification pauses + invalid-decision failure, tax GST computation + `NOT_FILED` + unsupported-rate gate, compliance rule engine + no-rules pause + critical-item approval, insurance assessment + `NOT_SUBMITTED`, recruitment protected-field stripping + shortlist approval, support auto-resolution + billing escalation, financial reporting verification + unsupported type, catalog + tenant isolation + unknown type |
| Backend `vitest run` | **141 passed** / 23 files — includes the new `service-workflows.integration.test.ts` (**5 tests**): TAX_GST end-to-end deliverable + sign-off, approval pause → client 403 → manager approve → delivery, clarification → client provides → completion, engine failure → honest FAILED + retry with `retryCount`, rejection → `REQUEST_CHANGES` + cross-firm isolation (403/404) |
| Frontend `vitest run` | **63 passed** / 8 files |
| `tsc --noEmit` | backend ✓, ai-engine ✓ |
| Production builds | backend `tsc` ✓, ai-engine `tsc` ✓, frontend vite ✓ |

## 5. External integrations & authorization boundaries (unchanged, stated plainly)

- **No tax filing integration exists** — tax packages are preparation
  packages, always `NOT_FILED`.
- **No insurer integration exists** — claim packages are always
  `NOT_SUBMITTED`.
- **No legal/regulatory confirmation** — compliance reports evaluate only
  firm-configured rules.
- **No calendar/ATS integration** — interview scheduling records slots
  (`calendarIntegration: 'not_configured'`).
- Razorpay payments remain gated on server-side signature verification.
- All agent tool access flows through the engine's service-secret API; no
  agent bypasses backend RBAC/tenant scoping.

## 6. How to reproduce

```bash
npm run install:all
npm --prefix backend test          # 141 passed
npm --prefix ai-engine test        # 100 passed + 2 skipped
npm --prefix frontend test         # 63 passed
npm --prefix backend run typecheck && npm --prefix ai-engine run typecheck
npm --prefix backend run build && npm --prefix ai-engine run build && npm --prefix frontend run build
npm run setup && npm run dev       # mongo :27017, engine :8000, api :5000, vite :5173
```

Service-workflow smoke run against a live stack:

```bash
curl -s -X POST localhost:8000/api/v1/workflows/service?wait=true \
  -H 'x-service-secret: <AI_ENGINE_SECRET>' -H 'content-type: application/json' \
  -d '{"companyId":"<firmId>","userId":"<userId>","serviceType":"bookkeeping",
       "input":{"transactions":[{"date":"2026-11-02","description":"Airtel broadband bill","amountRupees":1999,"direction":"debit"}]}}'
```
