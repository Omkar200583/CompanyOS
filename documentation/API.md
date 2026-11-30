# API Reference (summary)

Base URL: `http://localhost:5000/api/v1` (the same router is also mounted on
`/api` for compatibility). All responses are JSON
`{ ok: true, … }` or `{ error: { code, message, details? } }`.
Authentication: `Authorization: Bearer <JWT>` on everything except `/health`
and the public registration + webhook endpoints. Full module-level details:
`backend/docs/api/api-reference.md`.

## Health
| Method | Path | Auth |
|---|---|---|
| GET | `/health` | — |

## Auth & accounts
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | public — creates the first admin (firm registration follows via `/companies`) |
| POST | `/auth/request-access` | public — manager/employee sign-up → **inactive** account in the named firm |
| POST | `/auth/login` · `/auth/logout` · GET `/auth/me` | JWT in/out |
| POST | `/auth/forgot-password` · `/auth/reset-password` | single-use hashed token, 30 min expiry, rate-limited |
| GET/POST/PATCH/DELETE | `/users`, `/users/:id` | admin — company-scoped user management |

## Firms & clients
| Method | Path | Notes |
|---|---|---|
| POST | `/companies` | admin creates their firm (slug assigned) |
| GET/PATCH | `/companies/current` | firm settings |
| GET | `/clients` | firm-scoped client list |
| POST | `/clients/register` | **public** customer self-registration (firm name required when several firms exist) |
| POST | `/clients/onboard` | admin/manager onboards a client org + users |

## Service catalog, subscriptions & billing
| Method | Path | Notes |
|---|---|---|
| GET | `/services/catalog` | the eight professional services |
| POST/GET | `/subscriptions` | subscribe a client org (quota/plan) |
| GET | `/billing/ledger` · `/billing/ledger/export.csv` | tenant-scoped invoice history |
| POST | `/billing/ledger/:id/pay` | **verified Razorpay fields required**; admin manual adjustment with reason is audited |

## Service-job engine
| Method | Path | Notes |
|---|---|---|
| POST | `/service-requests` | create job |
| POST | `/service-requests/:id/documents` | vault upload |
| POST | `/service-requests/:id/submit` | run AI workflow |
| GET | `/service-requests` · `/service-requests/:id/status` | list / lifecycle detail |
| GET | `/service-requests/:id/deliverable` | fetch deliverable (marks DOWNLOADED) |
| GET | `/service-requests/:id/documents/:documentId/download` | authorized download |
| POST | `/service-requests/:id/cancel` | cancel with reason |
| GET | `/service-requests/:id/execution` | A2 AI service-workflow execution detail (plan, per-step status/summaries, decisions, deliverables, verification) |
| POST | `/service-requests/:id/decisions/:decisionId` | record a human decision on a paused execution (`approve`/`reject` = staff, `provide`/`skip` = client/staff) and resume it |
| GET | `/workbench/queue` | review queue |
| POST | `/workbench/deliverables/:serviceRequestId/decision` | approve / request_revision / reject |

## Invoices (expense side) & payments
| Method | Path | Notes |
|---|---|---|
| POST | `/invoices/upload` | multipart, field `invoices` |
| POST | `/invoices/process` | async AI processing → `{executionId, statusUrl}` |
| GET/PATCH/DELETE | `/invoices…` | role-gated CRUD |
| POST | `/payments/order` | backend creates the Razorpay order (secret stays server-side) |
| POST | `/payments/verify` | **server-side signature verification** → ledger settle |
| POST | `/payments/webhook` | Razorpay webhook — HMAC over raw body, idempotent |
| GET | `/payments` · `/payments/:id` · `/payments/:id/invoice.pdf` | history / detail / PDF receipt |
| POST | `/payments/:paymentId/refund` | refund status |
| GET | `/payments/reconcile` | admin/manager consistency report |

## A2 service workflows (AI engine — service-secret only)

| Method | Path | Purpose |
|---|---|---|
| GET | `/workflows/services` | catalog of the 8 service workflow definitions + steps |
| POST | `/workflows/service?wait=true` | start a service workflow (`serviceType`: bookkeeping, tax_preparation, compliance, insurance_claims, recruitment, customer_support, financial_reporting, invoice_processing) |
| GET | `/workflows/service/:executionId` | full step-by-step execution detail |
| GET | `/workflows?companyId=&workflowType=service_workflow` | list executions (admin monitoring via backend `GET /workflows/service-executions`) |
| POST | `/workflows/:executionId/resume` | resume a paused execution (`type: service_decision`, `action`, `decidedBy`, `comment?`, `data?`) |

Backend monitoring endpoint (staff-only): `GET /workflows/service-executions` lists the firm's service executions incl. failed/paused.

## AI engine (proxied — the browser never calls the engine)
| Method | Path | Notes |
|---|---|---|
| GET | `/agents/status` | live agent/tool registry from the engine |
| POST | `/agents/execute` | free-form agent task |
| GET | `/agents/executions` · `/agents/executions/:id` | execution records (retryCount, failureReason, duration) |
| POST | `/agents/executions/:id/retry` | retry a failed invoice-processing execution |
| POST | `/agents/executions/:id/resume` | human-review resumption |
| POST | `/ai/chat` · `/ai/chat/stream` | assistant (client_success agent) |

## Departments, compliance, tax, insurance, recruitment, support, workflows
Domain modules (`/departments`, `/compliance…`, `/tax…`, `/insurance…`,
`/recruitment…`, `/support…`, `/workflows…`, `/phase3…`, `/firm-ops…`) all run
through the same auth/RBAC/tenant guards; see `backend/docs/modules/business-modules.md`.

## Error codes
`VALIDATION_ERROR` (400) · `UNAUTHORIZED` (401) · `FORBIDDEN` (403) ·
`NOT_FOUND` (404) · `CONFLICT` (409) · `PAYLOAD_TOO_LARGE` (413) ·
`PAYMENT_UNCONFIGURED` / `INVALID_WEBHOOK_SIGNATURE` (503/400) ·
`RATE_LIMITED` (429) · `BAD_GATEWAY` (502, AI engine unavailable) ·
`INTERNAL_ERROR` (500, details only in development).
