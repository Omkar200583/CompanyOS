# CompanyOS — How the application works (verified from the source)

## 1. Pages and URLs (clean URLs, no `#`)
| URL | What opens |
|---|---|
| `/` | Landing page: choose a portal, or "Sign in (any role)", or "Register a new firm" |
| `/admin` `/manager` `/user` (`/customer`) `/employee` `/vendor` | That portal. Logged out -> its login page. Logged in with the right role -> its dashboard |
| `/<portal>/login` | Portal login |
| `/<portal>/forgot-password`, `/<portal>/reset-password?token=…` | Password recovery (also `/forgot-password`, `/reset-password` for accounts with no portal) |
| `/user/register`, `/vendor/register` | The only public registration forms (see section 3) |
| `/<portal>/dashboard` and sidebar pages | Portal workspace (70 pages across the five portals) |
| `/app/…` | Older shared workspace (billing ledger, invoices, approvals, AI command center, departments…) |

## 2. Sign-in and redirects
1. User opens a portal login (or the generic sign-in) and submits email + password.
2. Frontend calls `POST /auth/login`; backend returns a JWT and the user (with `role`).
3. The JWT is stored in the browser and sent as `Authorization: Bearer …` on every API call. On reload the app restores the session with `GET /auth/me`.
4. Role -> portal: `admin` -> /admin, `manager` -> /manager, `accountant`/`EXPERT_REVIEWER` -> /employee, `CLIENT_ADMIN`/`CLIENT_USER` -> /user, `VENDOR` -> /vendor.
5. Wrong portal: a manager who signs in at `/admin/login` is sent to the manager dashboard; typing an `/admin/...` URL as a manager also redirects there.
6. No session: any protected URL redirects to that portal's login. A 401 from the API clears the token.
7. These frontend guards are convenience only; the backend re-checks the JWT and role on every protected request.

## 3. Who can create which account
- **Admin:** created when a firm is registered ("Register a new firm"). No public admin signup beyond that.
- **Manager / Employee (accountant, expert reviewer):** created by an admin (Admin -> Managers / Employees).
- **Customer:** invited by the firm through client onboarding (Admin -> Customers -> Onboard a client). `/user/register` also lets a customer self-register: it calls `POST /clients/register` and creates a client organization plus a `CLIENT_ADMIN` account under the named firm (firm name is required when the deployment hosts more than one firm). A firm itself is only created from `/admin/register`.
- **Vendor:** self-registers at `/vendor/register` (name, email, password >= 8 chars, firm name when several firms exist). All `/vendor/*` private routes require the `VENDOR` role and are scoped to the vendor's own work orders, deliverables and payments.

## 4. Forgot / reset password (already implemented in the backend and frontend)
1. "Forgot password?" on any login -> enter email -> `POST /auth/forgot-password`. The reply is identical whether or not the account exists.
2. Backend creates a random one-time token, stores only its SHA-256 hash with a 30-minute expiry, and e-mails a link to the user's own portal (`/<portal>/reset-password?token=…`). With no mail transport configured the link is only written to the server log in development.
3. User sets a new password -> `POST /auth/reset-password`. The token is single-use; the password is re-hashed; tokens issued before the change stop working; an audit entry is written. Both endpoints are rate-limited (10 per 15 minutes).

## 5. Money
Customer picks a service -> `POST /payments/order` -> Razorpay checkout in the browser -> `POST /payments/verify` -> the **backend** verifies the signature (the secret never reaches the browser) -> invoice and payment history update. Billing ledger: `/app/billing`.

## 6. AI
Browser -> backend (`/ai/chat`, `/ai/chat/stream`, workflow endpoints) -> AI engine, authenticated with the shared `x-service-secret`. The browser never talks to the AI engine. If the AI path is unavailable the chat shows a clearly labelled local fallback, not a live model answer. Human approval screens (Approvals, Workbench) sit between AI output and delivery.

## 7. What is verified vs not
Verified: 70 role-portal pages + 128 legacy pages load without errors for 5 roles (mocked API); 19 browser journeys (landing -> login -> dashboard, wrong role, no session, wrong password, forgot/reset); 60 unit/UI tests; build; backend typecheck.
Not verified (no MongoDB in the build sandbox): real data in dashboards, real login against the backend, e-mail delivery, payments against Razorpay, live AI/Groq. See COMPANYOS_FINAL_REPORT.md.
