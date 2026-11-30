# Backend Security

## Middleware stack (in request order)

1. `helmet()` — security headers; `x-powered-by` disabled
2. `cors` — open in development; locked to `FRONTEND_URL` in production, credentials allowed
3. `express.json({limit: '2mb'})` — oversized/malformed bodies → structured 413/400
4. Global rate limit — 300 req/min/IP (health endpoint skipped)
5. Credential limiter — 50 req/15 min/IP on register/login (429 with `RATE_LIMITED`)
6. Request logging (pino, health skipped)

## Validation

- Zod schemas parse **body, query and params**; parsed (coerced) values replace raw input (`middleware/validate.middleware.ts`).
- Validation failures → 400 `VALIDATION_ERROR` with per-field details.
- MongoDB `CastError` (bad ObjectId) → 400, not 500.

## File upload security (`middleware/upload.middleware.ts` + `services/storage.service.ts`)

- Mime allow-list: `application/pdf`, `image/png`, `image/jpeg`; everything else → 400.
- Limits: 10 MB per file, max 10 files (multer `LIMIT_FILE_SIZE` → 413).
- Files are stored with **random UUID names** (original names only in the DB), under `DATA_DIR/uploads/<companyId>/`.
- Path-traversal guard: reads/deletes are only permitted inside the upload root.
- Uploaded documents are treated as **untrusted data** — never executed, never parsed for instructions.

## Multi-tenancy

- `companyId` always derives from the authenticated user record.
- Every find/update/delete is company-scoped; foreign ids → 404 (verified by tests).
- Storage, policies, reports, executions and audit logs are all tenant-scoped.

## Service-to-service authentication

- `x-service-secret` header required by the AI Engine on all `/api/v1/*` routes.
- The backend's Axios client injects it; the secret exists only in server env vars, never in responses or logs.
- Engine outages/rejections surface as `502 BAD_GATEWAY` with no internal details leaked.

## Error handling

- One centralized handler (`middleware/error.middleware.ts`): typed AppErrors, Zod issues, Mongoose validation/Cast errors, duplicate keys (409), multer and body-parser errors.
- No stack traces in any response; production hides internal messages (`500 INTERNAL_ERROR`).
- Unhandled errors are logged server-side with full context.

## Audit trail

Every sensitive action is written via `writeAudit()`: registrations, logins and failed logins (with IP), uploads, workflow starts/resumes, approval decisions, policy changes, report generation, user administration. Logs are append-only, tenant-scoped and contain no credentials.
