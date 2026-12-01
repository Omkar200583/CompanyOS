# Backend API Reference

Base URL: `http://localhost:5000/api/v1` — every route below is relative to it.
Auth: `Authorization: Bearer <JWT>` except `POST /auth/register`, `POST /auth/login`, `GET /health`.
Errors: `{ "error": { "code": "...", "message": "...", "details"? } }`.

## Health

| Method | Path | Description |
|---|---|---|
| GET | `/health` | liveness (public) |

## Auth

| Method | Path | Body / Notes | Roles |
|---|---|---|---|
| POST | `/auth/register` | `{name, email, password}` → `{user, token}` (201) | public, rate-limited |
| POST | `/auth/login` | `{email, password}` → `{user, token}` | public, rate-limited |
| POST | `/auth/logout` | acknowledges; client discards the token | any |
| GET | `/auth/me` | current user | any |

## Companies

| Method | Path | Notes | Roles |
|---|---|---|---|
| POST | `/companies` | `{name, gstin?, address?, currency?, settings?}` → 201; creator becomes admin | any (no company yet) |
| GET | `/companies/current` | current company | member |
| PATCH | `/companies/current` | partial update incl. `settings` | admin |

## Users (admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/users` | list current company's users |
| POST | `/users` | `{name, email, password, role}` → 201 |
| PATCH | `/users/:id` | `{role?, isActive?}` |

## Invoices

| Method | Path | Notes | Roles |
|---|---|---|---|
| POST | `/invoices/upload` | multipart field `invoices` (≤10 files, PDF/PNG/JPEG, 10 MB each) → `{count, invoices[]}` | accountant+ |
| GET | `/invoices` | `?status=&vendorName=&limit=&offset=` | member |
| GET | `/invoices/:id` | single invoice (404 across tenants) | member |
| PATCH | `/invoices/:id` | editable fields + status | accountant+ |
| DELETE | `/invoices/:id` | deletes record + stored file | admin |
| POST | `/invoices/process` | `{invoiceIds[]}` → `202 {executionId, status, statusUrl}`; 409 while in flight | member |

## Agents & workflows

| Method | Path | Notes |
|---|---|---|
| POST | `/agents/execute` | `{request, agent?, invoiceIds?}` → execution DTO (agents: manager, document, verification, finance, compliance, approval, reporting) |
| GET | `/agents/status` | proxied registry: agents, tools, LLM state |
| GET | `/agents/executions` | local records, `?status=` |
| GET | `/agents/executions/:id` | detail — re-syncs from the AI Engine first |
| POST | `/agents/executions/:id/resume` | `{type:'human_review', action:'continue'\|'exclude', comment?}` (approval decisions → 409, use /approvals) |

## Approvals (human decisions only)

| Method | Path | Notes | Roles |
|---|---|---|---|
| GET | `/approvals` | `?status=&invoiceId=&limit=&offset=` | member |
| GET | `/approvals/:id` | by approvalId | member |
| POST | `/approvals/:id/approve` | `{comment?}` — resumes the workflow | manager+ |
| POST | `/approvals/:id/reject` | `{comment?}` — resumes the workflow | manager+ |

## Policies

| Method | Path | Notes | Roles |
|---|---|---|---|
| GET | `/policies` | list (active first) | member |
| POST | `/policies` | `{name, rules{approvalThresholdRupees,…}}` → 201, version auto-increment | admin |
| PATCH | `/policies/:id` | rule changes bump version; `active` toggle | admin |
| DELETE | `/policies/:id` | refused while active (400) | admin |

## Reports

| Method | Path | Notes |
|---|---|---|
| GET | `/reports/monthly` | `?month=YYYY-MM` (default current) — persisted |
| GET | `/reports/expenses` | vendor-wise summary |
| GET | `/reports/compliance` | duplicate/invalid/pending counts + warnings |
| GET | `/reports/export` | `?type=expenses&format=csv\|json&month=` |

## Audit

| Method | Path | Notes | Roles |
|---|---|---|---|
| GET | `/audit-logs` | `?action=&resourceType=&resourceId=&limit=&offset=` | manager+ |

## cURL examples

```bash
TOKEN=$(curl -s -X POST localhost:5000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"Passw0rd!123"}' | jq -r .token)
curl -s localhost:5000/api/v1/invoices -H "Authorization: Bearer $TOKEN"
curl -s -X POST localhost:5000/api/v1/invoices/process -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"invoiceIds":["<id1>","<id2>"]}'
```

A complete runnable scenario: `scripts/run-e2e.sh` (bash+jq) or `scripts/run-e2e.ps1` (PowerShell), or import `postman/CompanyOS.postman_collection.json`.
