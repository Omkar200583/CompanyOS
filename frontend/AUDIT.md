# CompanyOS Frontend — Source Code Audit

Date: 2026-11-26 · Audited from `companyos-frontend-full.zip` (src/, tests/, config) + `companyos-folder-structure.txt` (backend/ai-engine tree)

## 1. Existing architecture (verified from source)

- **Stack**: React 18.3 + Vite 5 + React Router 6 (HashRouter) + Recharts 2.12 + Vitest/RTL. No TypeScript config — `.tsx` files are consumed through the Vite esbuild pipeline (works, but no type checking).
- **State**: single `StoreProvider` (`src/store.jsx`, useReducer + context) holding user, company, invoices, approvals, executions, policies, audit, service catalog, subscriptions, service requests, workbench queue, notifications, billing ledger, UI state.
- **API layer**: `src/api.js` — `api(path, {method, body, form, raw})` against `baseUrl` (default `http://localhost:5000/api/v1`, overridable in Settings, persisted to `localStorage.companyos-api`), JWT in `localStorage.companyos-token`, structured errors (`code`, `status`, `details`), auto-token-clear on 401, `testHealth()`.
- **Routing**: `App.jsx` renders `<Landing/>` (auth gate) when not connected; after login renders a shell with sidebar and `/app/*` routes. Views are client-side guarded by role lists (`ROLEOK` in `format.js`: team→admin, audit/engagements→admin+manager, workbench→admin+manager+reviewer).
- **Design system**: `src/styles.css` (ported vanilla design tokens; dark navy sidebar, Inter, light/dark themes, responsive ≤960px drawer, 375px-safe).

### Backend reality (from folder-structure.txt)

Backend `modules/` contains ONLY: agents, approvals, audit, auth (login/register/logout/me), companies, invoices, policies, reports, users. Plus `services/notification.service.js`. There are **no** payment/razorpay, chatbot/ai-chat, subscription, service-catalog, service-request, workbench, billing, sla, escalation, department, client-value, retention, operations-schedules, or doc-collection route files in the backend tree. The frontend already calls many of those endpoints (`/subscriptions`, `/service-requests`, `/workbench/queue`, `/notifications`, `/billing/ledger`, `/clients/onboard`, `/services/catalog`, phase3 `/sla/*`, `/escalations`, `/client-value/*`, `/operations/schedules`, `/retention/*`, `/doc-collection/*`, `/insights/summary`, `/firm-ops/*`, `/departments*`) — i.e. the frontend is ahead of the backend snapshot we have; those routes exist only in the user's newer backend, which is not in the ZIP. I keep those calls exactly as-is and follow the same conventions for new code.

## 2. Feature classification

### A. Already implemented and working (verified: tests + build pass; 9/9 tests)
| Area | Evidence |
|---|---|
| Auth: login / register / company bootstrap / session restore / logout | `views/auth.jsx`, `store.jsx` (`login`, `register`, `createCompany`, `enterWorkspace`, `logout`), `api.js` token handling |
| Finance ops dashboards: Overview, Invoice Inbox/Upload/Details, Workflow Monitor, Execution Details, Exceptions, Approvals, Analytics, Vendors, Policies, Team, Audit, Settings | `views/operations.jsx`, `workflow.jsx`, `finance.jsx`, `admin.jsx` |
| AI Command Center (agent registry status) | `views/intel.jsx` → `/agents/status` |
| Client portal: catalog, subscribe, service request + docs upload + submit, lifecycle tracker, deliverable + PDF download | `views/client-portal.jsx`, store actions |
| Firm: client onboarding (`/clients/onboard`), engagements view | `views/engagements.jsx` |
| Expert workbench queue + sign-off decisions | `views/workbench.jsx` |
| Notifications center + scan + read flags | `views/notifications.jsx` |
| Billing ledger + CSV export + scheduler tick | `views/billing-ledger.jsx` |
| Phase 3: firm ops panel, department cases panel, client health view | `components/phase3/*` (with bugs, see B) |
| RBAC view-level hiding (Team/Audit/Upload/Workbench/Engagements), role badges | `format.js` `canSee`/`canUpload`/`canDecide`, `App.jsx` NAV filters |
| Theme (light/dark), toasts, skeletons, empty/error states, responsive sidebar | `styles.css`, `App.jsx` |

### B. Implemented but broken (bugs found by code reading)
1. **`components/phase3/FirmPhase3Panel.tsx`** — `handleCreateSchedule`, `handleRunSchedule`, `handleRunDue`, `handleEvaluateSla`, `handleSendDocReminders`, `handleNotifyRenewals`, `handleResolveEscalation` all reference `opts` which is defined only inside `refreshAll()`. Every one of those buttons throws `ReferenceError: opts is not defined` at click. **Fixed** (hoisted `const opts = { token, baseUrl }`).
2. **`components/phase3/ClientPhase3View.tsx`** — same bug in `handleRaiseEscalation`. **Fixed**.
3. **`api/client.js`** — reads token from `localStorage.companyos_token` but the app stores it as `companyos-token`; also ignores the user-configurable base URL from Settings. The Role Dashboards built on it (`RoleDashboardShell`) therefore always fail auth/404. **Fixed** (re-exported through a shared client that uses `getToken()`/`getBaseUrl()` from `api.js`).
4. **`RoleDashboardsHub`** shows all five role dashboards as tabs to any user (no role scoping), and each dashboard is a generic 165-line shell — no role-specific content (see C).
5. `views/auth.jsx` register flow creates an admin bootstrap account for any signup (matches backend contract: first user of a company bootstraps as admin; public users cannot self-register as admin/manager of an existing company — the backend rejects unknown roles). Kept as-is; role selection is deliberately absent per security requirements.

### C. Implemented but incomplete
| Feature | Gap |
|---|---|
| Role dashboards (Customer/Admin/Employee/Manager/Vendor) | Only a generic shared shell; no role-specific sections, no navigation into them by role, no role-aware redirect after login |
| AI Assistant (`views/intel.jsx`) | Rule-based only, hardcoded regex answers; banner admits it should map to the backend AI assistant endpoint. No floating chatbot, no conversation history, no timestamps, no per-role awareness |
| Departments | `DepartmentCasesPanel` lists 7 hardcoded department codes; the required 10 CompanyOS departments (Accounting & Bookkeeping, Tax Preparation, GST & Compliance, Payroll & HR, Insurance Claims, Recruitment & Hiring, Customer Support, Vendor Management, Financial Advisory, Client Management) have no dedicated pages/cards/pricing/request forms |
| Payments | Nothing. `.env` has `VITE_RAZORPAY_KEY_ID=rzp_test_…` but zero Razorpay code in `src/`. No checkout, no payment history, no invoices-for-payment, no refund status |
| Employee/Manager/Vendor experiences | No assigned-tasks view, no team management view, no vendor dashboard, no vendor registration |

### D. Missing completely (generated in this pass)
- `services/` layer: payments, chatbot, departments, vendor, employee/manager work APIs
- `hooks/`: useRazorpay (SDK loader), useChat (streaming conversation), useDepartments, usePayments
- Payments module UI: checkout page, payment result handling, payments history, transaction details, invoice display, refund status
- Chatbot module UI: floating widget, expandable window, history, timestamps, typing indicator, new/clear conversation, mobile responsive
- Departments module UI: 10-department catalog, service detail, request form, workflow/approval status
- Role workspace pages wired to real APIs + route protection + role-aware redirect
- Tests for all of the above

### E. Requires backend API (documented, frontend ready)
- **Razorpay**: backend endpoints `POST /payments/order` (create order), `POST /payments/verify` (signature verification — the ONLY trusted success path), `GET /payments` (history), `GET /payments/:id` (details), `POST /payments/:id/refund` (refund status). The frontend implements the full flow against these contracts; signature verification happens backend-side (frontend never trusts `handler.success` alone — it waits for the verified response; on verification failure the payment is displayed as failed/pending, never as paid).
- **AI chatbot**: `POST /ai/chat` (JSON `{message, conversationId?, context?}` → `{reply, conversationId}`), streaming variant `POST /ai/chat/stream` (SSE, `data:` lines). Frontend tries the backend AI endpoint first; falls back to the existing deterministic tenant-data engine (clearly labelled) when the endpoint is absent — no fake canned answers are presented as AI.
- **Vendor/employee/manager specifics**: vendor profile/agreements/assigned work (`/vendor/*`), employee assigned tasks (`/workbench/queue`, `/departments` — already used), manager team ops (`/users`, `/workbench`, `/sla` — already used).

### F. Requires external credentials
- `VITE_RAZORPAY_KEY_ID` (present in `.env` as `rzp_test_<redacted>` — public key id only; the secret key must remain server-side and is never referenced in frontend code).

### G. Requires testing (executed in this pass)
- Existing suite (api/app/format) — passes 9/9 before changes.
- New suites: payments flow, chatbot service, departments, role guard/redirects, dashboard smoke tests (see Test results).

## 3. Conventions kept

- All new API calls go through `src/api.js` `api()` (JWT, base URL from Settings, structured errors).
- New UI uses the existing design system classes (`card`, `btn`, `badge`, `table-wrap`, `field`, `chip`, `empty`, `skeleton`, `chat`, `bubble`, `typing`…); only additive CSS was appended to `styles.css`.
- No existing file deleted; backups in the ZIP (`*.phase3-backup` etc.) left untouched.
