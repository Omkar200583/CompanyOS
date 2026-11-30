# CompanyOS A2 - Sign-up / login error fixes

## Root causes
| Console error | Actual cause | Fix |
|---|---|---|
| `POST /clients/register 404`, `POST /auth/request-access 404` | Empty database: no firm registered yet. Backend answered a plain `404 NOT_FOUND`, indistinguishable from a missing route. An old backend process still on port 5000 gives the same symptom. | `409 NO_FIRM_CONFIGURED` with a clear message. Wrong firm name = `404 FIRM_NOT_FOUND`; several firms and none named = `400 FIRM_REQUIRED`. |
| `POST /clients/register 400` | Validation / firm-required error shown only as "Request validation failed". | Frontend `api.js` appends failing fields, e.g. `(password: ...)`. |
| `POST /auth/login 401` | Manager/employee sign-up creates an INACTIVE account until an admin approves it; login looked like a wrong password. | New optional `accessStatus: 'PENDING'`. After the CORRECT password, login returns `403 ACCOUNT_PENDING_APPROVAL`. Wrong password / admin-deactivated stay generic 401. Admin activation (`PATCH /users/:id {isActive:true}`) clears it. |
| Vendor form blamed a missing route for every error | Misleading suffix | Shown only when the route is really missing. |

## Files changed
backend: src/utils/errors.ts, src/services/firm-resolution.service.ts, src/models/user.model.ts, src/modules/auth/auth.controller.ts, src/modules/users/users.routes.ts, tests/signup-errors.test.ts (new)
frontend: src/api.js, src/modules/customer/auth/CustomerRegister.jsx, src/shared/components/StaffRegister.jsx, src/modules/vendor/auth/VendorRegister.jsx

## Use it correctly
1. Stop any old process on port 5000, start THIS backend.
2. Open /admin/register FIRST and create the firm.
3. Customers: /user/register. Managers/employees: request access, then an admin activates them before sign-in.

## Verified (actual runs)
Backend 126 passed (122 baseline + 4 new), tsc clean. Frontend 63 passed, vite build OK. AI engine 82 passed / 2 skipped, tsc clean. Live run (MongoDB 7.0.34 + AI engine + backend): 19/19 sign-up/login/approval/role-escalation checks.
NOT verified: Razorpay, SMTP, live Groq (no credentials), browser journeys, eight-service workflow tests, tablet/mobile layouts.
