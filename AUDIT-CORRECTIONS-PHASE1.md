# Phase 1 corrections (2026-11-30)

## Security
- `backend/src/modules/vendor/vendor.routes.ts`: every private `/vendor/*` route now uses `requireAuth + requireCompany + requireRole('VENDOR')`.
- Assignments list returns only work items whose `vendorId` is the caller's (the firm-wide `VENDOR_MANAGEMENT` department items are no longer included).
- Work-order detail and deliverable submission are scoped to the caller's `vendorId`; closed (APPROVED/COMPLETED) orders cannot be re-submitted.
- `/vendor/payments` is scoped by the new `FirmPaymentEvent.vendorId` field; `/vendor/deliverables` only returns reports linked to the vendor's own work items.
- `resolveVendor` rejects a vendor record belonging to another firm and no longer auto-creates a record for a user that already carries a `vendorId`.
- `firm-ops`: vendor overview is always vendor-filtered (a vendor with no link sees nothing); vendors cannot create work items; a supplied `vendorId` must belong to the caller's firm.

## Dashboards
- New store action `loadServiceRequests()`; Employee and Manager bootstraps now call it, so dashboard KPIs (open, completed, overdue, SLA) are populated.

## Docs
- `WORKING_FLOW.md` (root and frontend): customer registration (`POST /clients/register`, CLIENT_ADMIN) and vendor registration/authorization corrected. Self-registration already requires a firm name when more than one firm exists (`firm-resolution.service.ts`).

## Tests added
- `backend/tests/vendor-isolation.test.ts` (6 tests)
- `frontend/tests/dashboard-bootstrap.test.jsx` (2 tests)

## Verification status
| Check | Result |
|---|---|
| Backend `tsc --noEmit` | Passed |
| Frontend tests | 65/65 passed (63 existing + 2 new) |
| Frontend production build | Passed |
| Frontend/backend endpoint cross-check | 93 frontend paths checked; the 11 flagged by the script were all false positives (array-mounted or mapped routes) |
| Backend vitest suite incl. new vendor tests | NOT RUN - needs a MongoDB binary download that the sandbox blocks. Run `cd backend && npm test` locally. |
| AI engine tests, Groq, Brevo, Razorpay, OCR | Not touched / not run |


## Additional integration defect found during follow-up review (2026-11-30)

### Firm Operations → AI Engine (critical)
- The firm-operations route called `POST /api/v1/workflows/execute`, which is not registered by the AI engine. The failure was swallowed, and the route then marked non-approval work items `COMPLETED` even though no agent had run.
- Corrected `backend/src/modules/firm-ops/firm-ops.routes.ts` to use the existing authenticated `aiEngine` client and its real endpoints:
  - Dedicated A2 service workflows via `/api/v1/workflows/service?wait=true`.
  - Payroll via `/api/v1/agents/execute` with `serviceDomain: PAYROLL`.
- Added explicit department-to-workflow mapping. Departments without an implemented workflow (`VENDOR_MANAGEMENT`, `CLIENT_MANAGEMENT`) remain `NEW` with a clear manual-processing message instead of being falsely completed.
- Work-item status now follows the actual engine result: `COMPLETED`, `PENDING_APPROVAL`, `WAITING_FOR_INPUT`, `AI_PROCESSING`, or `FAILED`.
- Engine failures are persisted as `FAILED` and returned as HTTP 502; no silent success.
- Added `WAITING_FOR_INPUT` and `FAILED` to the FirmWorkItem model enum.

### Verification limitation
This follow-up correction was reviewed against the AI engine's actual route definitions and the existing backend `aiEngine` client. It has **not** yet been run through backend TypeScript compilation or a live MongoDB + AI Engine integration test in this environment. Re-run backend `tsc --noEmit`, backend tests, and the firm-operations-to-engine flow locally before deployment.
