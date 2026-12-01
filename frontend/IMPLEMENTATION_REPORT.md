# CompanyOS — Five Independent Role-Based Frontend Applications

Date: 2026-11-26 · Base: `companyos-frontend-full.zip` (existing code preserved) + the earlier workspace release (see `RELEASE1_WORKSPACES_REPORT.md`)

## 1. What this release adds

The previous release delivered five role workspaces under `/app/workspace/*`. This release restructures the
frontend into **five complete, independent frontend applications**, each with its own base route, folder tree,
authentication screens, layout, navigation, pages, services, hooks and styles — while preserving every
existing route and feature:

| Application | Base route | Persona (backend role) | Experience |
|---|---|---|---|
| CompanyOS Admin | `/admin` | `admin` | Enterprise command center (indigo) |
| CompanyOS Customer | `/user` | `CLIENT_ADMIN`, `CLIENT_USER` | Modern service portal (teal) |
| CompanyOS Employee | `/employee` | `accountant`, `reviewer` | Productivity & task workspace (amber) |
| CompanyOS Manager | `/manager` | `manager` | Operations & team control center (violet) |
| CompanyOS Vendor | `/vendor` | `vendor` | Professional partner portal (cyan) |

Role access is **strict**: each role may only enter its own application. Unauthorized visits are redirected to
the user's own application home by `src/app/guards/RoleGuard.jsx`; unauthenticated visits go to that
application's own login. Frontend guards mirror — never replace — backend authorization on every API call.

## 2. Folder structure (new code)

```
src/
├── app/
│   ├── router.jsx                     # WorkspaceShell: mounts each app under /admin /user /employee /manager /vendor
│   └── guards/
│       ├── AuthGuard.jsx              # session + needsCompany handling per application
│       └── RoleGuard.jsx              # strict single-role-per-application enforcement
├── shared/
│   ├── components/
│   │   ├── ui.jsx                     # Page, Section, Empty, Loading, Unavailable, StatusBadge, Toolbar, SearchInput, Field, NotFound, DependencyNote (+ re-exported StatCard)
│   │   ├── Toast.jsx                  # global toast (moved out of App.jsx, shared)
│   │   ├── NotificationBell.jsx       # header bell with unread badge, mark-read, center link
│   │   ├── ProfileMenu.jsx            # header profile dropdown (profile/settings/theme/logout)
│   │   └── AssistantPage.jsx          # full-page AI chat (SSE streaming, labelled fallback)
│   ├── contexts/AppContext.jsx        # per-application config (base, label, home)
│   ├── hooks/useCollection.js         # generic loader (items/error/loading/reload)
│   ├── utilities/nav.js               # breadcrumbs + search helpers
│   ├── utilities/assistantBridge.js   # chatbot fallback bridge (extracted from App.jsx)
│   └── styles/app-shell.css           # .co-* shell primitives, auth screens, assistant, mobile nav
└── modules/
    ├── admin/      auth/ layouts/ pages/(19) components/ hooks/ services/ styles/ index.jsx
    ├── customer/   auth/ layouts/ pages/(16) hooks/ services/ styles/ index.jsx
    ├── employee/   auth/ layouts/ pages/(11) hooks/ services/ styles/ index.jsx
    ├── manager/    auth/ layouts/ pages/(14) hooks/ services/ styles/ index.jsx
    ├── vendor/     auth/ layouts/ pages/(11) hooks/ services/ styles/ index.jsx
    └── roles.js                       # PERSONAS + ROLE_APPS (route bases, allowed roles, homes, logins)
```

Every module's `index.jsx` is its route table; layouts live in `layouts/` and own their sidebar, header,
breadcrumbs, notification bell, profile menu and mobile navigation — **no universal role-switching sidebar**.
Low-level primitives are shared; navigation and branding are per-application.

## 3. Routes (all connected, tested)

**Admin:** `/admin/login`, `/admin/dashboard`, `/admin/users`, `/admin/customers`, `/admin/employees`,
`/admin/managers`, `/admin/vendors`, `/admin/departments`, `/admin/services`, `/admin/operations`,
`/admin/ai-agents`, `/admin/workflows`, `/admin/approvals`, `/admin/finance`, `/admin/payments`,
`/admin/invoices`, `/admin/compliance`, `/admin/analytics`, `/admin/reports`, `/admin/audit-logs`,
`/admin/settings`.

**Customer:** `/user/login`, `/user/register`, `/user/dashboard`, `/user/services`, `/user/services/:serviceId`,
`/user/departments`, `/user/requests`, `/user/requests/:requestId`, `/user/orders`, `/user/checkout`,
`/user/payments`, `/user/payments/:paymentId`, `/user/invoices`, `/user/documents`, `/user/assistant`,
`/user/notifications`, `/user/support`, `/user/profile`, `/user/settings`.

**Employee:** `/employee/login`, `/employee/dashboard`, `/employee/tasks`, `/employee/tasks/:taskId`,
`/employee/clients`, `/employee/projects`, `/employee/verification`, `/employee/submissions`,
`/employee/department`, `/employee/notifications`, `/employee/performance`, `/employee/profile`,
`/employee/settings`.

**Manager:** `/manager/login`, `/manager/dashboard`, `/manager/team`, `/manager/employees`, `/manager/tasks`,
`/manager/operations`, `/manager/service-requests`, `/manager/deliverable-reviews`, `/manager/approvals`,
`/manager/sla`, `/manager/escalations`, `/manager/departments`, `/manager/reports`, `/manager/notifications`,
`/manager/profile`, `/manager/settings`.

**Vendor:** `/vendor/login`, `/vendor/register`, `/vendor/dashboard`, `/vendor/profile`, `/vendor/agreements`,
`/vendor/work-orders`, `/vendor/work-orders/:workOrderId`, `/vendor/deliverables`, `/vendor/documents`,
`/vendor/invoices`, `/vendor/payments`, `/vendor/notifications`, `/vendor/settings`.

**Backward compatibility (all preserved and tested):** every `/app/*` route (overview, invoices, workflow,
approvals, phase3, portal, engagements, workbench, notifications, billing, command, analytics, vendors,
assistant, policies, team, audit, settings, departments, role-dashboards, executions) and the five legacy
`/app/workspace/*` workspaces still render. The legacy sidebar's "My workspace" button and post-login
redirects now lead to the new applications (`homeFor()` returns `/admin/dashboard`, `/user/dashboard`,
`/employee/dashboard`, `/manager/dashboard`, `/vendor/dashboard`; `viewer` still lands on `/app/overview`).

## 4. Authentication

- Independent login pages per application, each with role validation: signing in at the wrong application
  shows an honest message ("your account is a Manager account — taking you there") and redirects to the
  user's own application. All of them use the existing `actions.login()` / JWT storage — **one token store,
  one API client, no duplicated auth**.
- `/user/register` — business registration via the existing `POST /auth/register` + company bootstrap; the
  page states honestly that the backend assigns the company-administrator role to the first account.
- `/vendor/register` — `POST /vendor/register` contract; the backend's real error is shown until deployed.
- Admin and manager logins explicitly state there is **no public signup** — accounts are provisioned in the
  Admin application (`/admin/users|employees|managers`).
- Session restoration, session-expiry handling (401 clears the token via `api.js`), company-bootstrap
  redirect for accounts without a tenant, logout everywhere.

## 5. Real integrations (no fakes)

- **Razorpay** (`/user/checkout`, `/user/payments`, `/admin/payments`): backend order → Checkout SDK with
  public `VITE_RAZORPAY_KEY_ID` only → **backend signature verification decides success** → verified
  payments, invoice PDF download, refunds. The tampered-signature test still proves unverified payments can
  never show as successful.
- **AI chatbot**: floating widget mounted in every application + full-page assistant per app
  (`/user/assistant` et al.). SSE streaming first, JSON second, deterministic workspace-data engine as a
  clearly-labelled fallback when the AI route is offline. No hardcoded "AI" replies.
- **Ten departments** on `/user/departments` (catalog + buy into checkout + request form), `/admin/departments`
  (catalog coverage + cases), `/employee/department`, `/manager/departments`.
- All data flows through the central `api()` client and existing store actions; each module adds its own
  service layer (`admin.api.js`, `customer.api.js`, `employee.api.js`, `manager.api.js`, `vendor.api.js`)
  that composes the central client and existing services — no invented endpoints.

## 6. Bugs fixed in this release

| # | File | Bug | Fix |
|---|---|---|---|
| 7 | `api/phase3.api.ts` | `getBase()` did not strip `/api/v1` from the configured base URL → every SLA/escalation/phase-3 call fetched `…/api/v1/api/v1/…` and could only 404 | strip trailing `/api/v1` in `getBase()` |
| 8 | `shared/components/NotificationBell.jsx` (caught during build) | effect depended on the `actions` object identity (new object every store render) → infinite fetch loop | run once per mount |

## 7. Test results (executed)

```
npm test (vitest run)
Test Files  8 passed (8)
     Tests  53 passed (53)
```

New suite `tests/role-apps.test.jsx` (17 tests) covers: each application's own login page at its own route
(signed out), unauthenticated `/admin/dashboard` → `/admin/login` redirect, each role landing on its own
dashboard with its own navigation and application badge, strict wrong-role redirects (manager → Admin app
bounced to `/manager/dashboard`; admin → Customer app bounced to `/admin/dashboard`; customer → Employee app
bounced to `/user/dashboard`), registration pages only where permitted (`/user/register`, `/vendor/register`;
**no** admin/manager registration anywhere), assistant mount inside the applications, and legacy
compatibility (`/app/workspace/customer` and `/app/overview` still render). `tests/departments.test.js` now
also asserts the new application homes and `canAccessRoleApp()` strictness; `tests/app.test.jsx` asserts the
admin lands on the new Admin application after login.

## 8. Build results (executed)

```
npm run build → ✓ built in 3.25s
dist/index.html 0.60 kB · CSS 33.92 kB (gzip 7.51) · JS 1,058.67 kB (gzip 276.21)
```

`vite preview` smoke check: HTTP 200 on shell and assets. The >500 kB chunk warning is pre-existing
(recharts in the legacy bundle); not addressed to avoid changing the existing bundle strategy.

## 9. Backend dependencies (restated; frontend ready, real errors shown until deployed)

1. **Payments module** — `POST /payments/order`, `POST /payments/verify`, `GET /payments`,
   `GET /payments/:id`, `POST /payments/:id/refund`, `GET /payments/:id/invoice.pdf` + `RAZORPAY_KEY_ID` /
   `RAZORPAY_KEY_SECRET` in backend env.
2. **AI chat routes** — `POST /ai/chat`, `POST /ai/chat/stream` bridging to the LangChain/LangGraph engine.
3. **Vendor routes** — `/vendor/profile`, `/vendor/agreements`, `/vendor/assignments`,
   `/vendor/assignments/:id/deliverable`, `/vendor/requests`, `/vendor/deliverables`, `/vendor/payments`,
   `POST /vendor/register`, plus (interface-ready, documented) `POST /vendor/invoices`,
   `POST /vendor/documents` and a `vendor` role in backend auth. The Vendor application renders real backend
   errors and mocks nothing.
4. Task *assignment to a named employee* has no backend endpoint; managers create department work via
   `POST /service-requests` and the AI workflow routes it to the expert queue — stated in the UI.

## 10. Environment variables

| Variable | Where | Notes |
|---|---|---|
| `VITE_API_URL` | frontend `.env` | default `http://localhost:5000/api/v1`; runtime-configurable in Settings of each app |
| `VITE_RAZORPAY_KEY_ID` | frontend `.env` | public key only |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | **backend** env | secret never in the frontend |
