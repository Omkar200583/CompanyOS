# CompanyOS A2 — Audit & Corrections (this pass)

All numbers below come from commands executed in this pass (Node 22, MongoDB 7.0.34 real `mongod`).

## Baseline before changes
Backend 141/141, AI engine 100 passed + 2 skipped, frontend 63/63, both `tsc --noEmit` clean, Vite build OK.

## Gaps found and fixed
| # | Finding | Fix | Evidence |
|---|---|---|---|
| 1 | **Upload type trusted the client-declared Content-Type** on all three upload paths (invoices, service-request vault, vendor documents). A renamed executable sent as `application/pdf` was stored. | `backend/src/services/storage.service.ts`: `detectMimeFromContent` / `verifyUploadContent` check magic bytes (PDF, PNG, JPEG; CSV = clean UTF-8 text). Declared type must be allowed AND match content; stored mime is the verified one. | `tests/upload-security.test.ts` (7 tests) + live run: disguised `.pdf` executable → HTTP 400 for every service |
| 2 | **Financial Reporting could not be requested by customers**: the engine has the `financial_reporting` workflow but no catalog domain mapped to it. | New `FINANCIAL_REPORTING` domain in catalog/request/SLA/recurring-task models and phase3 validators, `serviceTypeForDomain` mapping, catalog seed entry. | Test added; live run: 5 engine steps, deliverable, `COMPLETED` |
| 3 | **Catalog seed ran only on an empty collection**, so existing databases never receive newly added services. | `ensureCatalogSeeded` now inserts missing default slugs only (never overwrites admin edits). | Covered by the test above; live DB gained the service |
| 4 | No `.gitignore`; `backend/.data-test/` (test uploads) shipped inside the previous ZIP. | `.gitignore` added; packaging excludes data/test artifacts, `.env`, `node_modules`, `dist`. | ZIP content check |
| 5 | NoSQL-operator injection had no explicit regression test. | `tests/nosql-injection.test.ts` (3 tests): operator objects in login → 400/401, no token; query operators don't widen listing. | Passing (no code change needed) |

New live verification tool: `scripts/e2e-live.mjs` (real backend + real AI engine).

## Executed results
| Command | Result |
|---|---|
| backend `tsc --noEmit` | pass |
| backend `vitest run` | 25 files, **152/152** |
| ai-engine `tsc --noEmit` | pass |
| ai-engine `vitest run` | 19 files, **100 passed, 2 skipped** (OCR fixture PNG absent) |
| frontend `vitest run` | 8 files, **63/63** |
| frontend `vite build` | pass |
| `npm run check` (3 live processes) | all 5 checks passed |
| `node scripts/e2e-live.mjs` | 36 PASS / 0 FAIL |

## Live E2E: what actually happened per service (sample data was deliberately minimal)
Produced a deliverable: INVOICE_PROCESSING, FINANCIAL_REPORTING, CLIENT_SUCCESS, PAYROLL (PAYROLL lands in HUMAN_REVIEW).
**Paused with `awaiting_decision`** (engine asked for more input/clarification): ACCOUNTING, TAX_GST, COMPLIANCE, LEGAL_DOCUMENTS, RECRUITMENT, CUSTOMER_SUPPORT, INSURANCE. This is the intended honest behaviour with an incomplete request, **not** proof of end-to-end completion for those seven live. Their full pipelines (including completion, approvals, deliverables) are covered by `ai-engine/tests/service-workflows.test.ts` (18 tests) and the backend integration tests, which use a mocked engine HTTP contract.

## Dependency audit (`npm audit`)
- backend: zod high (memory exhaustion on oversized collections; fix is a breaking v4 upgrade). Mitigated by the 2 MB JSON body limit; **not upgraded**.
- ai-engine: 9 findings (zod, langsmith, uuid, langgraph-checkpoint-mongodb); fixes need breaking upgrades; **not upgraded**. Body limit is 25 MB but the service is secret-authenticated and not browser reachable.
- frontend: react-router-dom moderate (SSR hydration only; this is a client-side SPA); dev-only findings in vitest/esbuild. **Not upgraded.**

## NOT verified / not done (read before relying on this)
- Razorpay (no keys), SMTP delivery, live Groq inference (no key; deterministic fallbacks are what ran), insurer/tax-filing/interview-scheduling integrations (not implemented; outputs are NOT_FILED / NOT_SUBMITTED by design).
- No browser/UI journeys were executed in this pass; no tablet/mobile checks.
- Eight-journey E2E from the brief was **not** run in full against the live engine (see above).
- No lint tooling exists in the project; none was added. No refresh-token mechanism exists (JWT only).
- Frontend: not re-audited button-by-button in this pass; earlier reports' claims are unchanged and unre-verified.
- Service catalog differs from the brief: Legal, Payroll and Client Success are catalog services; "Bookkeeping" is the ACCOUNTING domain.

## Readiness classification
**Tested MVP / integrated prototype.** Not production-ready: payments, email and LLM are unverified live, seven workflows were not driven to completion live, and known dependency advisories remain.
