# Backend Business Modules

All modules live in `backend/src/modules/<name>/` and are mounted under `/api/v1` by `src/routes/index.ts`.

## auth
Registration (bootstrap admin), login (bcrypt verify + JWT), logout (stateless), `/auth/me`. Failed logins are audited (`auth.login_failed`). Rate-limited credential endpoints.

## users (admin only)
List users of the current company, create users (`role: admin|manager|accountant|viewer`), patch role / `isActive`. Deactivated users are rejected immediately on their next request (middleware reloads the user record each call).

## companies
`POST /companies` — creator becomes admin and is linked to the company. `GET/PATCH /companies/current` — settings include `approvalThresholdRupees` (kept in sync with the active policy) and `monthlyBudgetRupees`. PATCH is admin-only.

## invoices
Upload (multipart `invoices[]`, PDF/PNG/JPEG ≤ 10 MB, stored per-tenant with SHA-256 checksum), list (status/vendor filters, limit/offset), get, patch (editable fields + status), delete (removes the stored file too). `POST /invoices/process` starts the job-based AI workflow for the given invoice ids; in-flight duplicates return 409.

## agents
Proxy into the AI Engine: `POST /agents/execute` (single agent task), `GET /agents/status` (registry), executions list/detail (detail triggers a sync), `POST /agents/executions/:id/resume` — **human review decisions only** (`{type:'human_review', action:'continue'|'exclude'}`); approval decisions must go through the approvals module so the ledger stays consistent (mismatched attempts get 409).

## approvals
Mirrors the AI Engine's approval ledger. `GET /approvals?status=pending&invoiceId=…`, `GET /approvals/:id`, and the human decisions `POST /approvals/:id/approve|reject` — manager/admin only, requester cannot decide their own request, double decisions return 400. A decision resumes the workflow (`decisions[]`), syncs side effects (invoice `approved`/`rejected`, vendor ledger, execution record) and audits `approval.human_approved|rejected`.

## policies
Versioned company policy: `POST` creates the next version and syncs the company approval threshold; `PATCH` bumps the version on rule changes; `DELETE` refuses to remove the active version. Rules: `approvalThresholdRupees`, `monthlyBudgetRupees`, `requiredFields`, `duplicateWindowDays`, `maxInvoiceAgeDays`, `blockedVendors`, `currency`.

## reports
Deterministic, tenant-scoped reports computed from the invoice ledger (not from the LLM): `monthly` (totals, approved/pending splits, status breakdown, vendor summary), `expenses` (vendor-wise), `compliance` (duplicate/invalid/pending counts + warnings, explicitly "not a legal or tax certification"), `export` (CSV or JSON). Generated reports are persisted in `reports`.

## audit
`GET /audit-logs` (admin/manager): tenant-scoped, filterable by `action`, `resourceType`, `resourceId`, paginated. Write path: `writeAudit()` helper used by every sensitive action (auth events, uploads, workflow starts, review submissions, human decisions, policy changes, report generation).
