# CompanyOS — frontend + backend + AI engine

| Service | Folder | Port | Talks to |
|---|---|---|---|
| Frontend (React/Vite) | `frontend/` | 5173 | backend only (`VITE_API_URL`) |
| Backend (Express/Mongo) | `backend/` | 5000 | MongoDB, AI engine (`AI_ENGINE_URL` + `x-service-secret`) |
| AI engine (LangGraph) | `ai-engine/` | 8000 | MongoDB; accepts only calls carrying the shared secret |

The browser never calls the AI engine. `AI_ENGINE_SECRET` must be identical in `backend/.env` and `ai-engine/.env`.

Full documentation lives in [`documentation/`](documentation/README.md): installation, PowerShell commands, authentication & roles, the A2 service-job lifecycle, the eight professional services, the A2 service-workflow engine, API, AI integration, payments, database & backups, testing, and the implementation reports.

## Run it
```
npm run setup        # writes the 3 .env files with matching secrets
npm run install:all
npm run dev          # starts all three (MongoDB must be running on 127.0.0.1:27017)
npm run check        # in another terminal: proves the three are connected
```
Or with Docker: `AI_ENGINE_SECRET=$(openssl rand -hex 32) JWT_SECRET=$(openssl rand -hex 32) docker compose up --build`

Optional: put a `GROQ_API_KEY` in `ai-engine/.env` for live LLM answers; without it the engine uses its offline rule-based fallbacks.

## Changed in this version
- **A2 service-specific autonomous workflows implemented** (see `documentation/SERVICE-WORKFLOWS.md` and `documentation/IMPLEMENTATION-REPORT-SERVICE-WORKFLOWS.md`): Bookkeeping, Tax Preparation, Compliance, Insurance Claims, Recruitment, Customer Support, Financial Reporting (and Invoice Processing delegation) now execute as dedicated multi-step LangGraph workflows with deterministic logic, MongoDB-persisted step progress, human approval/clarification pauses, verification gates and audited deliverables.
- Service-request submit runs the mapped service workflow; customers see live per-step AI progress, pending information/approval requests and engine deliverables on the request-tracking page; staff decide approvals from the new decision endpoint.
- Honest-failure rules enforced and tested: engine failure ⇒ job FAILED + retry; verification failure ⇒ no deliverables; tax packages always `NOT_FILED`, insurance packages always `NOT_SUBMITTED`; compliance only evaluates firm-configured rules; recruitment strips protected characteristics before scoring.
- Test evidence (executed, see `TESTING_REPORT.md`): backend **141/141**, AI engine **100 passed + 2 OCR skips**, frontend **63/63**, all typechecks and production builds pass.
- AI engine test expectations updated for the 10-node graph (client_success + domain_specialist were added without updating tests).
- Backend no longer answers 500 to client-side upload mistakes: Multer errors map to 400/413.
- Frontend bundle split into cacheable vendor chunks (1,138 KB single file → app 566 KB + react 156 KB + charts 332 KB + misc 82 KB).
- AI engine down no longer produces a fake "completed" deliverable: the request becomes `FAILED` (with `failureReason`), the API answers 502, the customer sees a Retry button, and re-submitting re-runs it.
- Sign-up pages for admin, manager, employee (customer and vendor already had one), all linked to the sign-in pages and to each other.
- New `POST /auth/request-access`: manager/employee sign-up creates an **inactive** account in the named firm; an admin activates it (Admin → Users, `PATCH /users/:id {isActive:true}`) and can adjust the role. No token is issued before approval.
- `FRONTEND_URL` default fixed to the Vite port 5173 (production CORS uses it).

## Still open (needs external services / your decision)
- Groq live inference: add a `GROQ_API_KEY` to `ai-engine/.env`; without it the engine uses its offline rule-based fallbacks (all tests cover the fallback path).
- Razorpay and SMTP delivery need real credentials to be exercised end to end.
- Reviewer sign-off: only admin and manager may use the workbench decision routes, so accountants and expert reviewers cannot complete sign-off. Decide who may sign off, then change the role guard and add a test per role.

## First-time order (important)
A fresh database has no firm, so customers and vendors cannot sign up yet. Do this once:
1. Open `/admin/register` → create the admin account and the firm → you land on the Admin dashboard.
2. Now `/user/register` (customer) and `/vendor/register` (vendor) work and open their own dashboards.
3. Managers/employees sign up at `/manager/register` or `/employee/register`; the admin activates them in Admin → Users.

Customer sign-up is `POST /clients/register` (client organization + CLIENT_ADMIN under the first firm).

## If `/auth/request-access` returns 404
Two possible causes: (1) the backend process is an old copy — stop it and start `backend/` from this project; (2) the firm name you typed doesn't exist. The browser console only shows "404"; open the Network tab → the response says which. Leave the firm field empty to join the default firm.

## This pass (see `AUDIT-A2-CORRECTIONS.md`)
Magic-byte upload verification, Financial Reporting catalog service, additive catalog seeding, `.gitignore`, injection tests, `scripts/e2e-live.mjs`. Backend 152/152, AI engine 100 + 2 skipped, frontend 63/63.


## Follow-up integration correction
The Firm Operations work-item endpoint now calls the AI Engine's registered service-workflow or agent endpoint through the backend service client. It no longer calls the nonexistent `/workflows/execute` endpoint or marks an unexecuted job as completed. See `AUDIT-CORRECTIONS-PHASE1.md`; rerun backend typecheck and live integration tests before deployment.
