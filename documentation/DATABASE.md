# Database (MongoDB)

## Collections (main)

| Collection | Purpose | Key indexes |
|---|---|---|
| `users` | identity (role, companyId, firmId, vendorId) | email unique; companyId |
| `companies` | firms **and** client organizations (`tenantType`) | slug unique/sparse; firmId |
| `servicerequests` | **service jobs** (A2 lifecycle) | firmId; firmId+clientCompanyId+createdAt; firmId+processingStatus; workflowExecutionId |
| `servicecatalogs` | the eight services | slug unique |
| `clientsubscriptions` | client subscriptions + usage quotas | firmId+clientCompanyId |
| `subscriptionbillingledgers` | subscription invoices | ledgerId, invoiceNumber unique; providerPaymentId; firmId |
| `firmpaymentevents` | payment verify/webhook events | eventKey **unique** (idempotency); paymentId; orderId |
| `deliverablereports` | JSON/CSV/PDF artifacts + expert sign-off | serviceRequestId |
| `agentexecutions` | AI execution mirror (status, result, retryCount, failureReason, started/completed) | companyId+executionId unique |
| `clientnotifications` | persistent notifications (dedupeKey, readBy) | firmId; dedupeKey |
| `approvalrecords`, `invoices`, `vendors`, `policies`, `auditlogs`, department/escalation/SLA/recurring-task collections | module data | tenant + domain indexes |

## Rules

- **Tenant scoping**: every multi-tenant collection carries `firmId` (and client
  orgs `clientCompanyId`) and all queries filter by it from the JWT — never from
  client input.
- **Backward compatibility**: A2 changes are additive only — new optional
  fields (`statusHistory`, `retryCount`, `providerPaymentId`, `slug`, quality
  check, assignment fields), widened enums (legacy statuses/values remain
  valid), new indexes. No collection was dropped, renamed or reshaped.
- **Safe migrations**: the only data touch is the lazy `slug` backfill for
  pre-A2 firms (computed on first resolution, non-destructive). Everything else
  works with default values on read.

## Setup

MongoDB 6/7 on `mongodb://127.0.0.1:27017` (Docker or native service — see
INSTALLATION.md / POWERSHELL.md). The backend and AI engine use separate
databases (`companyos-backend`, `companyos-ai` per the generated `.env`).
`npm run setup` writes the URIs; change them for staging/production.

## Backup & restore (never drop live data)

```powershell
& "C:\Program Files\MongoDB\Server\7.0\bin\mongodump.exe" --uri="mongodb://127.0.0.1:27017" --out="C:\Backups\companyos-$(Get-Date -Format yyyyMMdd-HHmm)"
& "C:\Program Files\MongoDB\Server\7.0\bin\mongorestore.exe" --uri="mongodb://127.0.0.1:27017" "C:\Backups\companyos-20260101-1200"
```

Linux/macOS equivalents: `mongodump --out=...` / `mongorestore ...`.
Schedule dumps (Task Scheduler/cron) and keep at least one copy off the host.

## Tests

All automated suites use **mongodb-memory-server** (a separate in-memory mongod
booted per test run) — live data is never touched by tests. Point it at a local
binary with `MONGOMS_SYSTEM_BINARY` if the download host is unreachable.
