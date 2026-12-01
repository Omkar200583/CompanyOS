# Service-Job Lifecycle Engine (A2)

One authoritative MongoDB-backed job system lives in
`backend/src/services/service-job.service.ts` + `backend/src/models/service-request.model.ts`.
Every portal displays the same authoritative status, filtered by its permissions.

## Canonical pipeline

```
SUBMITTED → DOCUMENT_PENDING → DOCUMENT_REVIEW → AI_PROCESSING →
HUMAN_REVIEW → APPROVAL_PENDING → QUALITY_CHECK → DELIVERABLE_READY → COMPLETED
```

Exception states: `REJECTED`, `CANCELLED`, `FAILED`, `REQUEST_CHANGES`.

## Transition rules (enforced server-side, never in the frontend)

| From | Allowed to |
|---|---|
| SUBMITTED | DOCUMENT_PENDING, DOCUMENT_REVIEW, AI_PROCESSING, CANCELLED |
| DOCUMENT_PENDING | DOCUMENT_REVIEW, AI_PROCESSING, CANCELLED |
| DOCUMENT_REVIEW | AI_PROCESSING, REQUEST_CHANGES, CANCELLED |
| AI_PROCESSING | HUMAN_REVIEW, APPROVAL_PENDING, QUALITY_CHECK, FAILED, CANCELLED |
| HUMAN_REVIEW | APPROVAL_PENDING, QUALITY_CHECK, REQUEST_CHANGES, REJECTED, CANCELLED |
| APPROVAL_PENDING | QUALITY_CHECK, DELIVERABLE_READY, REQUEST_CHANGES, REJECTED, CANCELLED |
| QUALITY_CHECK | DELIVERABLE_READY, REQUEST_CHANGES, FAILED |
| DELIVERABLE_READY | COMPLETED, REQUEST_CHANGES |
| REQUEST_CHANGES | DOCUMENT_PENDING, DOCUMENT_REVIEW, AI_PROCESSING, CANCELLED |
| FAILED | SUBMITTED, DOCUMENT_PENDING, DOCUMENT_REVIEW, AI_PROCESSING, CANCELLED (retry) |
| REJECTED | DOCUMENT_PENDING, SUBMITTED, CANCELLED (staff reopen) |
| COMPLETED / CANCELLED | terminal — no further transitions |

**Role gates.** Staff (admin, manager, accountant, EXPERT_REVIEWER) may drive all
valid transitions. Customers may submit (advance to AI_PROCESSING), upload
documents (to DOCUMENT_REVIEW) and cancel only their own early-stage jobs.
Workflow-internal advances (AI finished → review/quality/completed) are marked
`systemActor` — the graph is still enforced and the human actor is recorded, but
the per-role gate does not block the engine's own pipeline.

**Duplicate prevention.** Every transition is an atomic compare-and-swap
(`findOneAndUpdate({_id, processingStatus: current}, …)`). A concurrent actor
that loses the race receives `409 CONFLICT` with the authoritative state — a
double-submit can never execute the AI workflow twice.

**History & reasons.** Each transition appends
`{from, to, by, byRole, byName, reason, at}` to `statusHistory` (returned in the
API, rendered in the customer tracking page). Rejection, change-request and
cancel reasons are stored on the job (`rejectionReason`, `changeRequestReason`,
`cancelReason`). `retryCount` increments on every FAILED → retry.

**Legacy compatibility.** Pre-A2 statuses (`DRAFT`, `DOCS_PENDING`,
`IN_PROGRESS`, `AWAITING_EXPERT`) remain valid in the enum, are treated as
aliases of their canonical counterparts, and existing records keep working — no
destructive migration.

## What is persisted on each job

Customer reference (`clientCompanyId`), firm/tenant (`firmId`), service type
(`serviceId` + `requestedDomain`), documents (vault refs with checksums), AI
execution id + history, processing output (deliverable report JSON/CSV/PDF with
audit hash), human decisions (`expertSignOff`), quality check record, approval
history (approval mirror collection), invoice references (billing ledger),
payment records (`providerPaymentId` after verification), notifications
(persistent, deduped), and the audit log entry for every state-changing call.

## Key endpoints

| Method & path | Purpose | Who |
|---|---|---|
| `POST /api/v1/service-requests` | create job (subscription/quota enforced) | staff + client |
| `POST /api/v1/service-requests/:id/documents` | upload into isolated vault | authorized scope |
| `POST /api/v1/service-requests/:id/submit` | run AI workflow → deliverable | authorized scope |
| `GET  /api/v1/service-requests/:id/status` | stages, display status, retry/failure info | authorized scope |
| `GET  /api/v1/service-requests/:id/documents/:documentId/download` | authorized download | authorized scope |
| `POST /api/v1/service-requests/:id/cancel` | cancel with reason | owner (early) / staff |
| `POST /api/v1/workbench/deliverables/:id/decision` | approve / request_revision / reject | admin, manager |
| `GET  /api/v1/workbench/queue` | review queue (HUMAN_REVIEW, APPROVAL_PENDING, …) | admin, manager |
