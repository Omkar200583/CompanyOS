# Backend Services

Business logic shared across modules lives in `backend/src/services/`.

## ai-engine.service.ts — AI Engine client

Axios instance with `baseURL: AI_ENGINE_URL` and the `x-service-secret` header.

- **Methods**: `health()`, `createInvoices(companyId, userId, payloads[], externalRefs[])`, `submitInvoiceProcessing(...)`, `submitMonthlyReport(...)`, `getExecution(companyId, executionId)`, `resumeExecution(companyId, executionId, resumeValue)`, `executeAgent(...)`, `status()`.
- **Resilience**: per-request timeout (`AI_ENGINE_TIMEOUT_MS`, default 180 s), 2 retries with 300/600 ms backoff on `ECONNREFUSED`/`ETIMEDOUT`/`ECONNRESET`/5xx.
- **Error mapping**: engine 404 → `NotFoundError`; 401 → `BadGatewayError` (secret rejected); 409 → conflict with `status: 409`; 400/422 → validation error carrying engine details; 5xx/unreachable → `BadGatewayError` (`502 BAD_GATEWAY`).
- Exposes `EngineExecutionDTO` (executionId, status, workflowType, invoiceIds, interrupt, result, error, history, timestamps) used across modules.

## invoice.service.ts — workflow coordination

- `ensureEngineInvoiceIds()` — uploads file payloads (base64, size-capped) to `POST /api/v1/invoices` once per invoice, caches `aiEngineInvoiceId` on the invoice document.
- `startInvoiceProcessing()` — rejects in-flight duplicates (409), marks invoices `processing`, submits the workflow, creates the `agentexecutions` job record and stamps `lastExecutionId`.
- `syncExecution()` — pulls the execution DTO, updates the job record, and on terminal states calls `applyExecutionSideEffects`.
- `applyExecutionSideEffects()` — on completion: maps each `result.report.data.invoices[]` row onto the tenant invoice (status + extracted fields via engine→local id mapping) and upserts the vendor ledger; on `human_approval` interrupts: mirrors `approvals[]` into the local approvals collection (status `pending_approval` on the invoice); on `human_review` interrupts: flags invoice statuses.
- `assertCanDecideApproval()` — same-company, pending, assigned-role and requester checks.

## storage.service.ts — invoice file storage

`saveUpload` (random UUID name under `DATA_DIR/uploads/<companyId>/`, SHA-256 checksum), `readFile` and `deleteFile` — both guarded against path traversal outside the upload root; company ids are sanitized before becoming folder names.

## notification.service.ts — notification abstraction

Records in-app notifications as audit events (`notification.sent`) and pino log lines. Deliberately never performs actions — it informs only. Email/Slack/webhook providers can be plugged in here without touching business logic.

## Logging (`utils/logger.ts`)

Pino structured JSON; `pino-pretty` in development; `LOG_LEVEL` configurable. Secrets, passwords and tokens are never logged (covered by a test that scans audit output).
