# A2 Implementation Report

Date: 2026-11-29 · Scope: the actual CompanyOS source (frontend, backend,
AI engine) — implementation, correction, integration and real test execution.

## 1. Baseline

Input archives supplied in this round: the original project ZIP
(`companyos-complete-updated (3).zip`) plus the previous corrected ZIP and
testing report. The corrected tree was confirmed byte-identical in content to
`CompanyOS-corrected.zip`, all three services were already runnable, and the
prior evidence (backend 113, frontend 63, AI 82, live E2E 60, browser journeys)
was independently re-verified by re-running the suites before any new work.

## 2. What was implemented in the A2 round

### Common service-job engine (14-state lifecycle)
- `backend/src/services/service-job.service.ts` — authoritative transition
  graph, per-role gates, **atomic compare-and-swap transitions** (duplicate
  processing impossible), full `statusHistory` (from/to/actor/reason/timestamp),
  retry counting, canonical/display status mapping, legacy-state aliases.
- Model: 17 valid statuses (14 required + legacy kept valid), reasons
  (rejection/change-request/cancel), `retryCount`, assignments, quality-check
  record, two new domains.
- Wired through creation, document upload, submit/AI execution (success chain
  HUMAN_REVIEW or QUALITY_CHECK→DELIVERABLE_READY→COMPLETED; honest FAILED),
  workbench decisions (approve chain, request_revision→REQUEST_CHANGES with
  reason, reject→REJECTED with reason), new `POST /service-requests/:id/cancel`.
- Workbench queue, progress stages and status APIs expose the canonical states.

### Security & multi-tenant hardening
- **Secure firm selection** (`firm-resolution.service.ts` + unique firm `slug`):
  removed the first-firm shortcut — with several firms present, public
  registration requires the exact firm name/slug; no tenant enumeration;
  pre-A2 firms backfilled lazily and non-destructively.
- **Payment proof requirement**: `POST /billing/ledger/:id/pay` no longer marks
  invoices paid without a server-verified Razorpay signature; admins have an
  audited manual-adjustment path. Added `providerPaymentId` to the ledger.
- **Authorized document downloads**: new
  `GET /service-requests/:id/documents/:documentId/download` (tenant + client
  scope + upload-root containment + audit). Previously there was no download
  endpoint at all.
- Multer client errors map to 400/413 (were 500). Raw-body capture added for
  webhook HMAC verification.

### Payments (Razorpay)
- `POST /payments/webhook` — raw-body HMAC verification (`x-razorpay-signature`),
  **idempotent** via unique `eventKey = webhook:<eventId>`, handles
  `payment.captured` (ledger settle), `payment.failed` (reason recorded),
  `refund.processed`; unknown events acknowledged.
- `GET /payments/reconcile` (admin/manager) — exact provider-link consistency
  report (paid-without-proof, paid-no-event, event-without-settlement, amount
  mismatches).
- Frontend: ledger invoices now settle through the verified checkout
  (`purpose: LEDGER_INVOICE`, `billingLedgerEntryId` carried into verify).

### AI engine integration
- Execution tracking extended: `retryCount`, `failureReason`, `startedAt`,
  `completedAt` on the execution mirror; new `POST /agents/executions/:id/retry`.
- Service classification covers the eight domains incl. the new
  `LEGAL_DOCUMENTS` + `COMPLIANCE` (also in department routing —
  `LEGAL_COMPLIANCE` no longer misroutes to TAX_GST).

### Frontend
- Customer tracking page rebuilt for the canonical lifecycle (live stages,
  status history table, retry/failure/change-request/cancel-reason display,
  cancel action with reason prompt).
- Requests list badges/filters cover all states (CANCELLED closed, etc.).
- Customer/vendor registration forms gained the firm field (secure selection).
- `useCollection` hook made StrictMode-safe (a real bug: pages could stay in
  "Loading…" forever after React 18's dev double-mount).
- Vendor chunk code-splitting (1,138 KB single bundle → app 566 KB + charts
  332 KB + react 156 KB + misc 82 KB) — behaviour unchanged.

### Database preservation
No database or collection was dropped; no data replaced. All changes additive
(new optional fields, widened enums, new indexes, lazy slug backfill). Tests
use a separate in-memory MongoDB. Backup/restore documented (DATABASE.md).

## 3. Test evidence (all executed this round)

| Suite | Result |
|---|---|
| Backend `npm test` (20 files incl. new A2 suite) | **124 / 124 passed** |
| AI engine `npm test` | **82 passed, 2 skipped** (missing scanned-PNG fixture) |
| Frontend `npm test` | **63 / 63 passed** |
| Backend + AI `tsc --noEmit` | PASSED |
| Frontend production build | PASSED |
| Live API E2E (`scripts/e2e-live.mjs`) against real services | **60 / 60 passed** |
| A2 live smoke (`scripts/a2-live-smoke.mjs`) | **11 / 11 passed** |
| `npm run check` (3-service connectivity) | all checks passed |
| Browser: 5-portal logins/redirects/logout/session + full job lifecycle + cancel + history in UI | PASSED (zero console errors) |

## 4. Newly discovered issues & fixes this round

| # | Issue | Fix |
|---|---|---|
| 1 | Job lifecycle had 7 states, no history, no duplicate protection | full engine (above) |
| 2 | Ledger invoices could be marked paid with **no payment proof** | verified-signature requirement + audited admin override |
| 3 | No webhook endpoint at all | implemented with HMAC + idempotency |
| 4 | No authorized document download endpoint | implemented with scope + containment + audit |
| 5 | First-firm registration shortcut in 3 public endpoints | firm-resolution service + slugs |
| 6 | `LEGAL_COMPLIANCE` department misrouted to TAX_GST | routes to LEGAL_DOCUMENTS |
| 7 | Doc-collection/SLA/notification/automation filters missed canonical states | filters updated (found via failing integration test) |
| 8 | Stale-transition bug: upload/submit used in-memory status after CAS | results re-synced; covered by tests |
| 9 | Customer role could not advance own job through DOCUMENT_REVIEW | role table extended (graph unchanged) |
| 10 | `useCollection` stuck in Loading under StrictMode dev | mounted-flag reset on remount |
| 11 | Client-side upload mistakes returned 500 | 400/413 mapping |
| 12 | Registration confusion: `/auth/request-access` 404 on **stale backends** (route verified mounted, regression test added) and multi-firm firm-name friction | sharper, actionable firm-name error messages; sandbox test-firm fixtures removed so fresh deployments register without the field |
| 13 | `GET /service-requests/:id/deliverable/pdf` did not exist — 3 UI download buttons always 404 | route added with the same tenant authorization + audit trail; the auto path (no expert sign-off) now also generates the PDF artifact so every deliverable is downloadable |
| 14 | LEGAL_DOCUMENTS and COMPLIANCE were dead end-to-end: the AI engine schema rejected both domains and the catalog seeded no service for them | both domains added to the AI schema/graph types; two new catalog services (Legal & Document Services, Compliance Management — 10 total); department-case AI failures are now logged, never swallowed silently |
| 15 | A vendor token could create and read customer service requests (tenant leak) | default-deny: vendors are blocked from all customer-portal data routes (service requests, subscriptions, billing, documents); only the vendor-neutral notification endpoints opt in |
| 16 | Deep-linking or refreshing a customer request page always showed "Request not found" (the page only read the cached list) | the detail hook now falls back to `GET /service-requests/:id`; verified by clicking through the real UI |
| 17 | No customer notification when a job FAILED | `SERVICE_REQUEST_FAILED` (critical) notification added to the model enum and emitted on failure |
| 18 | `/admin/profile` menu link dead; fictional workflow-graph names in the catalog | admin profile route + page added; all catalog `assignedWorkflowGraph` values normalized to the real `companyos_default` graph |

## 5. Known limitations (honest)

- **Groq live inference**: no API key in this environment — the deterministic
  fallback path is what ships and is what all tests cover; live model answers
  need `GROQ_API_KEY` and must be re-verified with it.
- **Razorpay live capture**: no credentials — the internal contract (order,
  verify, webhook HMAC, idempotency, reconciliation) is fully tested with
  locally computed signatures; live provider behaviour must be confirmed with
  real keys.
- **SMTP**: reset e-mails log the link in development; delivery needs a
  configured transport.
- **OCR tests** skip (scanned-PNG fixture not shipped; tessdata is present).
- **Statutory submissions** (GST filing, legal filings, insurance portal
  submission, payroll filings) are work products for human sign-off — actual
  government submissions need the firm's own authorized integrations and are
  never simulated here.

## Round 3 — Registration, approval & admin connectivity (merged external patch + completion)

An independently distributed sign-up/login patch (provided back as `files.zip`) was audited, merged
into the canonical source and COMPLETED. Its designed semantics are preserved and now fully wired
into an admin approval workflow.

### Root causes of the reported errors (all verified in source)
| Symptom | Actual cause | Status |
|---|---|---|
| `POST /auth/request-access` → 409 | `NO_FIRM_CONFIGURED` (no firm created yet) or duplicate email/pending request — designed, previously unclear | Clear coded messages; `REQUEST_ALREADY_PENDING` for duplicates; reapplication supported |
| `POST /auth/login` → 403 | `ACCOUNT_PENDING_APPROVAL` — correct password, account awaiting admin approval (generic 401 for wrong password) | Kept + surfaced; `ACCOUNT_REJECTED` added for rejected requests |
| `POST /clients/register` → 404 | `FIRM_NOT_FOUND` (wrong firm name) or stale backend process | Coded 404 with exact remediation message |
| `GET /users`, `PATCH /users/:id` → 401 | Expired/rotated JWT in localStorage (secret regenerated on re-setup) | api.js clears the token on 401 and broadcasts `companyos-session-expired`; cross-tab `storage` sync; stale in-memory token bug fixed |
| Users missing from Admin panel | No pending/rejected badge states and no dedicated requests view | New Access Requests page + status badges everywhere |

### Implemented (new in this round)
- Backend: `accessStatus` ('PENDING'/'REJECTED') + `accessRejectionReason` on users; duplicate-pending → `409 REQUEST_ALREADY_PENDING`; **secure reapplication after rejection** (202, resets to PENDING, audited `auth.access_reapplied`); `POST /users/:id/reject-access` (admin-only, reason required, audited `auth.access_rejected`, 409 guards for active/already-rejected); `GET /users` search + role/status filters + pagination; approval audit `auth.access_approved`; vendor-name collision returns a clear 409 (was cryptic E11000 "Duplicate resource").
- Frontend: new **Admin → Access Requests** page (`/admin/access-requests`, sidebar link) — real `/users?status=…` data, Pending/Rejected/Active/Disabled tabs, role filter, search, pagination, Approve + Reject-with-reason actions, rejection reasons displayed; pending/rejected badges + Approve action inside StaffTable (User Management / Employees / Managers); coded error messages in Staff/Vendor/Customer register forms; api.js validation-field naming, 401 session expiry event, cross-tab sync.
- Admin self-registration model documented in code: `/admin/register` creates the admin of a NEW firm only (its own tenant) — it can never grant access to an existing firm; granting 'admin' to an existing user is admin-only. Verified by test.
- Role coverage for staff sign-up: manager, accountant (employee), EXPERT_REVIEWER (all accepted by the backend enum).

### Tests (actual runs)
- Backend `npm test`: **136 / 136 passed** (22 files; +8 access-approval tests, +4 signup-error tests)
- Frontend `npm test`: **63 / 63**; vite production build ✓; backend + ai-engine `tsc --noEmit` ✓
- Live approval E2E (`scripts/a2-live-approval.mjs`): **19 / 19** (pending list, approve, reject+reason, reapply, login codes, manager 403s, vendor, firm errors)
- Live security E2E: **20 / 20**; browser check: Access Requests page drives real approve/reject with reason on live data
