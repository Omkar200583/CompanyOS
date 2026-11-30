# Backend Authentication Guide

## Registration — `POST /api/v1/auth/register`

1. Zod validation: `name` (2–120), `email`, `password` (8–128).
2. Duplicate email → `409 CONFLICT`.
3. Password hashed with **bcrypt, 12 rounds** (plaintext never stored or logged).
4. User created with `role: 'admin'`, `companyId: null` (bootstrap account — it joins a company via `POST /companies`).
5. JWT signed: `{ sub, companyId, role }`, expiry `JWT_EXPIRES_IN` (default `1d`).
6. Audited as `auth.registered` (with request IP).

## Login — `POST /api/v1/auth/login`

1. Lookup by lowercased email; unknown user or deactivated → generic `401 Invalid email or password`.
2. `bcrypt.compare` — failure writes an `auth.login_failed` audit event before responding 401.
3. Success updates `lastLoginAt`, writes `auth.login`, returns `{user, token}`.
4. Rate limit: 50 attempts / 15 min / IP (returns structured `429 RATE_LIMITED`).

## Token handling — `src/utils/jwt.ts`

- `signToken({sub, companyId, role})` with `JWT_SECRET` (production refuses default secrets).
- `verifyToken` rejects expired/tampered tokens → `401`.

## Request authorization — `src/middleware/auth.middleware.ts`

1. `requireAuth`: extract bearer token → `verifyToken` → **reload the user from MongoDB** → reject if missing or `isActive === false` (revocation is immediate; role changes take effect on the next request) → attach `req.user`.
2. `requireCompany`: reject with 403 when the user has no company.
3. `requireRole(...roles)`: rank check `viewer < accountant < manager < admin` → 403 otherwise.

## Approval authorization (extra layer)

For `POST /approvals/:id/approve|reject`:
- `assertCanDecideApproval` enforces: same company, approval still `pending`, and role ≥ the approval's `assignedRole` (manager).
- The requester of the approval cannot decide it themselves.
- Already-decided approvals return `400` with the current status.

## Rules

- Never store plaintext passwords; never log tokens, passwords or password hashes (tested: audit responses contain no `$2b$` hashes).
- Use a strong production `JWT_SECRET` (`openssl rand -hex 32`); rotate on compromise.
- The token contains only sub/companyId/role — no sensitive data; authorization is always re-checked server-side.
