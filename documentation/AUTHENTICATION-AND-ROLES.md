# Authentication, Roles & Multi-Tenant Security

## Identity model

- Single `users` collection; every user has `role`, `companyId` (their tenant), optional `firmId` (the serving firm), optional `vendorId`.
- Passwords: bcrypt, 12 rounds. Login compares with `bcrypt.compare`; failed logins are audited (`auth.login_failed`).
- Sessions: JWT bearer tokens signed with `JWT_SECRET` (HS256) carrying `{sub, companyId, role}`. Sent as `Authorization: Bearer …` on every API call.
- Password reset: single-use random token stored **only as SHA-256 hash** with a 30-minute expiry; completing a reset bumps `passwordChangedAt`, invalidates earlier sessions, and is audited. Both endpoints are rate-limited (10 / 15 min). The e-mailed link points at the user's own portal (`/admin/reset-password`, `/user/reset-password`, …).
- Inactive users (`isActive: false`) cannot log in — staff sign-ups start inactive until an admin activates them.

## The five portals and redirect targets

| Role | Portal route | Successful login lands on |
|---|---|---|
| `admin` | `/admin` | `/admin/dashboard` |
| `manager` | `/manager` | `/manager/dashboard` |
| `accountant`, `EXPERT_REVIEWER` | `/employee` | `/employee/dashboard` |
| `CLIENT_ADMIN`, `CLIENT_USER` | `/user` (alias `/customer`) | `/user/dashboard` |
| `VENDOR` | `/vendor` | `/vendor/dashboard` |

Wrong-portal visits are bounced to the user's own dashboard by frontend guards; the backend independently re-checks JWT + role + tenant on **every** request (`requireAuth` → `requireCompany` → `requireRole`). Frontend guards are convenience only.

## Role permission matrix (backend-enforced)

| Capability | admin | manager | accountant / EXPERT_REVIEWER | CLIENT_ADMIN | CLIENT_USER | VENDOR |
|---|---|---|---|---|---|---|
| User management (`/users` CRUD, activate) | ✔ | — | — | — | — | — |
| Audit logs (`/audit-logs`) | ✔ | ✔ | — | — | — | — |
| Firm operations, scheduler runs, SLA/escalation admin | ✔ | ✔ | — | — | — | — |
| Workbench sign-off (approve / request changes / reject) | ✔ | ✔ | — | — | — | — |
| Invoice upload / processing / delete | ✔ | ✔ | ✔ (no delete) | — | — | — |
| Payment reconciliation report | ✔ | ✔ | — | — | — | — |
| Manual ledger payment adjustment | ✔ (audited) | — | — | — | — | — |
| Service requests (own client org) | ✔ (firm scope) | ✔ | ✔ | ✔ | ✔ | — |
| Job cancel (own, early stages) | ✔ | ✔ | ✔ | ✔ | ✔ | — |
| Vendor profile, agreements, work orders, deliverables, own invoices | — | — | — | — | — | ✔ |
| Documents of their client org / firm | firm scope | firm scope | firm scope | own org | own org | per assignment |

## Secure firm selection (A2 — replaces the "first firm" shortcut)

`backend/src/services/firm-resolution.service.ts` is the single resolver for all
public self-registration endpoints (customer `/clients/register`, vendor
`/vendor/register`, staff `/auth/request-access`):

1. Caller supplies a **firm slug or exact (case-insensitive) firm name** (or id).
2. No name given:
   - exactly **one** firm exists → attached to it (single-firm deployments unchanged);
   - **multiple** firms exist → `400` asking to enter the firm's exact name — **no tenant enumeration**;
   - zero firms → `404` explaining an administrator must register first.
3. Unknown name → `404` with a generic message (no list of firms is ever returned).

Firms carry a unique URL-safe `slug` (assigned at creation; pre-A2 firms are
backfilled lazily, non-destructively, on first touch).

## Tenant isolation rules (enforced server-side)

- Every tenant-scoped query filters by `firmId` from the **token**, never from the request body.
- Client users are additionally narrowed to their `clientCompanyId` (`resolveTenantScope`).
- Resource loads use `loadAuthorizedServiceRequest` / equivalent guards → cross-firm access = `403`, cross-client = `403`, unknown = `404`.
- Document downloads verify tenant + client scope **and** confine the stored path inside the upload root (no path traversal, no identifier guessing).
- Role escalation is impossible through the API: only admins can change roles (`PATCH /users/:id`), and the role in the JWT is re-validated per request.
- Rate limiting: 300 req/min per IP globally; tighter buckets on credential endpoints.

## JWT/session handling details

- Tokens expire (`expiresIn` in `backend/src/utils/jwt.ts`); expired tokens → `401` and the frontend clears the session and redirects to the portal login.
- Logout acknowledges server-side and the frontend drops the token; deactivated users are rejected on the next request (`requireAuth` re-reads the user).
- Password change/reset invalidates prior sessions via `passwordChangedAt`.
