# Testing Instructions

Every command below runs against the actual suites shipped in this repository.
Nothing is labelled PASS unless the command was executed and its output
inspected (see IMPLEMENTATION-REPORT-A2.md for the recorded results).

## 1. Automated suites

```bash
npm run test:all                 # backend → ai-engine → frontend, in order
# individually:
npm --prefix backend test        # 141 tests / 23 files (vitest)
npm --prefix ai-engine test      # 100 tests + 2 OCR skips / 19 files
npm --prefix frontend test       # 63 tests / 8 files (jsdom)
```

The backend and AI suites boot an **in-memory MongoDB** automatically. To reuse
a local mongod instead of downloading a binary:

```bash
MONGOMS_SYSTEM_BINARY=$(command -v mongod) npm --prefix backend test
MONGOMS_SYSTEM_BINARY=$(command -v mongod) npm --prefix ai-engine test
```

(Windows PowerShell: `$env:MONGOMS_SYSTEM_BINARY = "C:\...\mongod.exe"`.)

## 2. Typechecks & build

```bash
npx --prefix backend tsc --noEmit -p backend/tsconfig.json
npx --prefix ai-engine tsc --noEmit -p ai-engine/tsconfig.json
npm --prefix frontend run build          # production bundle (code-split chunks)
```

## 3. Live integration (real services)

```bash
npm run setup && npm run dev     # terminals: mongo :27017, engine :8000, api :5000, vite :5173
npm run check                    # official 3-service connectivity check
```

Then the journey suites used in the A2 round (against the running stack):

```bash
node scripts/e2e-live.mjs        # 60 API checks: auth ×5 portals, RBAC denials,
                                 # tenant scoping, invoice CRUD, AI round trip, logout
node scripts/a2-live-smoke.mjs   # 11 checks: job lifecycle, cancel rules,
                                 # webhook mount/signature, reconciliation RBAC, retry endpoint
```

(The two scripts live in the project's `scripts/` folder once copied from the
delivery; they are plain Node ESM — no extra dependencies.)

## 4. Browser journeys (manual or agent-driven)

Key journeys verified in the A2 round with a real backend:

1. Landing → 5 portal cards → each portal login → correct dashboard.
2. Refresh → session persists; logout → protected URLs bounce to login.
3. Cross-role URL access (e.g. customer opens `/admin/dashboard`) → redirected home.
4. Wrong password → "Invalid email or password".
5. Customer creates a request → uploads documents → submits → workbench
   approval → deliverable; status timeline + history visible; cancel with reason.
6. Admin AI Agents page (`/admin/ai-agents`) shows the live engine registry.

## 5. What the suites cover (backend, 20 files)

auth (register/login/logout/reset) · users & companies RBAC · invoices CRUD +
roles · approvals & approval mirroring · audit-logs RBAC + tenancy ·
client-portal onboarding/catalog/requests + cross-tenant isolation · domain
calculator trace + signed PDF · phase3 modules (client value, SLA, doc
collection, recurring, retention, insights, escalations) · billing scheduler +
renewal dedupe · security (headers, rate limits) · tenant isolation ·
password reset · AI engine integration incl. human-in-the-loop resumption ·
workbench notifications · agents executions · policies · reports ·
validation · **A2 suite** (`tests/a2-lifecycle-payments.test.ts`: full
lifecycle + history, REQUEST_CHANGES + resubmit, cancel rules, webhook
signature/idempotency/failed-payment, ledger payment proof, firm selection,
document download authorization).
