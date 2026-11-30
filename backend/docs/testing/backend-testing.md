# Backend Testing

Run: `npm --prefix backend test` (or root `npm run test:backend`). Stack: **Vitest + Supertest**, in-memory MongoDB (`mongodb-memory-server`, booted once in `tests/global-setup.ts`).

## Test infrastructure

- `tests/setup.ts` — loads the Mongo URI, starts the in-process **mock AI Engine** (`tests/mock-ai-engine.ts`) and sets `AI_ENGINE_URL` before app modules are imported; exposes `resetDatabase()`.
- `tests/mock-ai-engine.ts` — mirrors the real engine's routes and DTO shapes, enforces `x-service-secret` (401 without it), keeps a stateful execution map (`mockEngineState`) plus helpers `setExecution()` / `resetMockEngine()` so tests simulate: queued → running → `waiting_for_input` (review/approval interrupts) → completed.
- `tests/helpers.ts` — `bootstrapCompany()` (register → company → manager user → login), `uploadInvoice()`, `makePdfBuffer()` (real single-page PDF), `makePngBuffer()`.
- App created per test file via `createApp()`; module registries are per-file so rate limiters reset between files.

## Suites (9 files, 83 tests)

| File | What it proves |
|---|---|
| `auth.test.ts` | register/login/me/logout, duplicate email 409, invalid payloads 400, wrong password 401 + audited |
| `companies-users.test.ts` | company creation & admin linking, second-company 400, admin-only PATCH, RBAC on user management, deactivation revokes access, tenant-scoped user lists |
| `invoices.test.ts` | upload validation (type/empty/multi), viewer forbidden, list filters + pagination, cross-tenant 404, patch + audit, delete (accountant forbidden), process kickoff with engine ids, side-effect sync to `verified`, in-flight duplicate 409, foreign-tenant process 404, payload validation |
| `agents-executions.test.ts` | status proxy, ad-hoc agent execute (+validation, unknown agent, audit), executions list scoping, resume guards (approval via resume → 409; human review → completed), 404s |
| `approvals.test.ts` | interrupt mirroring (amount ₹75,000, assignedRole manager), invoice `pending_approval`, accountant 400, manager approve → workflow completes → invoice `approved` → audit `approval.human_approved`, double decision 400, reject path |
| `policies.test.ts` | create v1 (admin only), validation, threshold synced to company settings, version bump on rule change, active-delete guard 400, deactivate+delete, cross-tenant 404 |
| `reports.test.ts` | monthly math (paise-exact totals), current-month default, malformed month 400, persisted reports, vendor summaries, compliance warnings, CSV header/rows, JSON export, tenant scoping |
| `audit.test.ts` | newest-first trail, action/resource filters, no password hashes in output, accountant 403, tenant scoping |
| `security.test.ts` | helmet headers, public health, structured 404, 413 oversized body, no stack traces, rate-limit 429, engine unreachable → 502 `BAD_GATEWAY` |

## Conventions

- Each file resets collections in `beforeAll`; per-test unique emails/companies prevent cross-file coupling.
- Money assertions are paise-exact (e.g. `totalRupees` 41500 = 29500 + 12000).
- No network or LLM access — deterministic and CI-safe.
- Current status: **83/83 passing** (`npm test` from `backend/` or root).
