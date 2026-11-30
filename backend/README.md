# CompanyOS Backend

The Node.js/Express API service of CompanyOS (port **5000**) — authentication, company/user management, invoice uploads and CRUD, approval management, reports, audit logs, and the bridge to the independent AI Engine (port **8000**).

Built with **Node.js + TypeScript + Express + Mongoose (MongoDB) + JWT + bcrypt + Multer + Zod + Helmet + express-rate-limit + Axios + Pino**.

---

## 1. Quick start

```powershell
# Windows PowerShell
cd backend
Copy-Item .env.example .env     # then edit .env (JWT_SECRET, AI_ENGINE_SECRET, MONGO_URI)
npm install
npm run dev                     # http://localhost:5000
```

```bash
# Linux / macOS
cd backend
cp .env.example .env
npm install
npm run dev
```

Requirements: **Node.js >= 20**, a running **MongoDB** (`MONGO_URI`) and the **AI Engine** running on `AI_ENGINE_URL` (default `http://localhost:8000`). See the AI Engine README for its setup.

Production:

```bash
npm run build   # emits dist/
npm start       # node dist/server.js (NODE_ENV=production refuses default secrets)
```

## 2. Endpoints

All routes are prefixed with `/api/v1` and (except `auth/register`, `auth/login`, `health`) require `Authorization: Bearer <JWT>`.

| Area | Method & Path | Notes |
| --- | --- | --- |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | JWT + bcrypt (12 rounds), credential endpoints rate-limited |
| Companies | `POST /companies`, `GET /companies/current`, `PATCH /companies/current` | Creator becomes admin; PATCH admin-only |
| Users | `GET/POST /users`, `PATCH /users/:id` | Admin-only, roles: admin / manager / accountant / viewer |
| Invoices | `POST /invoices/upload` (multipart, field `invoices`, PDF/PNG/JPEG ≤10MB), `GET /invoices`, `GET/PATCH/DELETE /invoices/:id` | Files stored per-tenant with SHA-256 checksums |
| Workflows | `POST /invoices/process` | Job-based: returns `202 { executionId }` immediately |
| Agents | `POST /agents/execute`, `GET /agents/status`, `GET /agents/executions`, `GET /agents/executions/:id`, `POST /agents/executions/:id/resume` | Human **review** decisions only (approval decisions go through `/approvals`) |
| Approvals | `GET /approvals`, `GET /approvals/:id`, `POST /approvals/:id/approve`, `POST /approvals/:id/reject` | Manager/admin; **humans only — never auto-approved** |
| Policies | `GET/POST /policies`, `PATCH/DELETE /policies/:id` | Approval thresholds, budgets, duplicate windows, blocked vendors |
| Reports | `GET /reports/monthly`, `GET /reports/expenses`, `GET /reports/compliance`, `GET /reports/export?format=json|csv` | Deterministic, paise-safe, tenant-scoped |
| Audit | `GET /audit-logs` | Admin/manager; append-only trail |

## 3. AI Engine integration

* Dedicated Axios client (`src/services/ai-engine.service.ts`) with the shared secret header `x-service-secret`, timeouts (`AI_ENGINE_TIMEOUT_MS`, default 180s) and bounded retries on transient errors.
* **Job-based pattern:** the backend creates a local execution record, submits the job (`202`), polls/syncs on demand (`GET /agents/executions/:id`), mirrors interrupts into `approvals`, resumes workflows on human decisions, and persists final results + side effects (invoice statuses, vendor ledger).
* The AI Engine is **never** exposed to public clients and **never** trusts client-sent `companyId` — every query is scoped to the authenticated user's tenant.
* Engine outages surface as structured `502 BAD_GATEWAY` responses, not crashes.

## 4. Security

* JWT auth with per-request user reload (deactivated users are rejected instantly), RBAC middleware, company-level tenant isolation on every query.
* Zod validation on bodies/queries; Helmet; CORS (`FRONTEND_URL` in production); rate limiting (global + stricter on credentials); upload allow-list, size limit and randomized storage names; centralized error handler (no stack traces leaked).
* Audit logs for every sensitive action (registrations, logins/failures, uploads, policy changes, workflow starts, human decisions).

## 5. Tests

```bash
npm test        # Vitest + Supertest, boots an in-memory MongoDB and a mock AI Engine
npm run typecheck
```

83 tests cover auth, companies/users, RBAC, tenant isolation, uploads/CRUD, workflow start/sync/resume, approval mirroring + decisions, policies, reports/CSV export, audit logs, rate limiting, security headers, oversized payloads, and AI-Engine outage handling. Full documentation: [`docs/`](docs/) — see also the shared [`../docs/INDEX.md`](../docs/INDEX.md).

## 6. Environment variables

See `.env.example` (`PORT`, `NODE_ENV`, `MONGO_URI`, `JWT_SECRET`, `AI_ENGINE_URL`, `AI_ENGINE_SECRET`, `FRONTEND_URL`, `DATA_DIR`, `JWT_EXPIRES_IN`, `LOG_LEVEL`, `AI_ENGINE_TIMEOUT_MS`). Never commit real secrets.
