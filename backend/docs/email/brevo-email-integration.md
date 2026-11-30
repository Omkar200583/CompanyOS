# CompanyOS — Brevo Transactional Email Integration

## Architecture

```
Frontend (browser)
   ↓  fetch (JWT bearer)
Express Backend  ──►  Centralized Email Service (backend/src/services/email/)
   │                       │  validation · templates · tracking · retries
   │                       ▼
   │                  Brevo API v3  (POST {BREVO_API_BASE_URL}/smtp/email)
   │                       ↓
   │                  Recipient inbox
   │
   └──►  Brevo transactional webhook → POST /api/v1/email/webhook
           (delivery / bounce / complaint events update the tracking record)
```

- The **API key never leaves the backend**. The browser only talks to Express.
- **Every** outgoing email goes through `sendEmail()` in
  `backend/src/services/email/email.service.ts` — no module calls Brevo (or
  any other provider) directly.
- `backend/src/services/email/email-hooks.ts` exposes the domain-level
  helpers used by business modules.
- The AI engine **never sends emails**; workflow notifications originate in
  backend services (service-job transitions, approvals, payments, support,
  escalations). AI workflows call backend APIs with the shared service secret
  (`x-service-secret`), which keeps authorization centralized.

## Configuration (backend/.env)

| Variable | Purpose | Default |
| --- | --- | --- |
| `BREVO_API_KEY` | Brevo v3 API key (`xkeys-...`) | empty → email unavailable |
| `BREVO_SENDER_EMAIL` | Verified sender address | empty → email unavailable |
| `BREVO_SENDER_NAME` | Display name | `CompanyOS` |
| `BREVO_API_BASE_URL` | API endpoint (override for tests) | `https://api.brevo.com/v3` |
| `BREVO_TIMEOUT_MS` | Per-request timeout | `15000` |
| `EMAIL_MAX_ATTEMPTS` | Bounded retry attempts | `3` |
| `EMAIL_RETRY_BASE_DELAY_MS` | Exponential backoff base (2s, 4s, …) | `2000` |
| `BREVO_WEBHOOK_SECRET` | Webhook HMAC / URL-token secret | empty → webhook disabled (503) |
| `EMAIL_VERIFICATION_REQUIRED` | Block login until the address is verified | `false` |
| `EMAIL_VERIFICATION_TOKEN_TTL_MINUTES` | Verification-link lifetime | `1440` |
| `EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES` | Resend throttle | `10` |

Behaviour when Brevo is **not configured**: the app keeps running. Email
attempts are persisted with status `FAILED` and an explanatory `lastError`
("Email service not configured: BREVO_API_KEY is not set, …") — the system
never pretends an email was sent. Password-reset links are additionally
printed to the server log in development (never in production).

## Delivery tracking

Every email is persisted in the `emailnotifications` collection
(`EmailNotificationModel`) with:

- `notificationId` (uuid), recipient, template, subject, related
  firm/user/service-request/workflow/invoice/payment/ticket ids;
- `status`: `QUEUED → SENDING → SENT` ( Brevo accepted the request ),
  `RETRYING` between attempts, `FAILED` when the send finally failed,
  `SUPPRESSED` for invalid recipients before any network call;
- `providerMessageId` (Brevo `message-id`), `providerStatusCode`,
  `attempts`, `lastError`, `nextRetryAt`;
- webhook-confirmed facts: `deliveredAt`, `bouncedAt`, `bounceReason`,
  `openedAt`.

**SENT ≠ delivered.** `SENT` means Brevo accepted the API request. Confirmed
delivery/bounce/complaint states are only written by the authenticated
webhook.

Admin endpoints (JWT + admin role):

- `GET /api/v1/email/status` — configuration health (no secrets).
- `GET /api/v1/email/notifications?status=&limit=` — tracking list + per-status counts.

## Webhook setup (Brevo)

1. In Brevo → Transactional → Webhooks, create a webhook for the
   `delivered`, `hardBounce`, `softBounce`, `spam`, `blocked`, `opened`
   events pointing to `https://<backend>/api/v1/email/webhook`.
2. Set `BREVO_WEBHOOK_SECRET` in the backend environment.
3. Authentication (either is sufficient):
   - Brevo signs the raw body with HMAC-SHA256 and sends it in the
     `X-Brevo-Signature` (or `X-Mailin-Signature`) header — verified
     constant-time against the secret; or
   - append `?token=<BREVO_WEBHOOK_SECRET>` to the webhook URL (Brevo's
     documented basic-auth/URL-credential option).
4. Without the secret the endpoint answers `503 WEBHOOK_DISABLED`.

## Templates

28 branded templates live in `backend/src/services/email/email.templates.ts`
(table-based responsive HTML + plain-text fallback, HTML-escaped dynamic
values): welcome, email verification, registration confirmation, password
reset, password changed, security login alert, staff/manager/employee/vendor/
customer/firm invitations, access approved, service-request confirmation,
missing documents, status update, task assignment, approval request/decision,
workflow completion/failure, deliverable ready, escalation, compliance and
deadline reminders, invoice issued, payment confirmation/failure, and support
ticket created/response/status.

## Retry & idempotency rules

- Retriable: network errors, HTTP 429, HTTP 5xx → exponential backoff
  (unref'd timers, max `EMAIL_MAX_ATTEMPTS`), then `FAILED`.
- Non-retriable: other 4xx (invalid recipient, auth) → `FAILED` immediately.
- Business flows call the fire-and-forget wrappers, so an email outage can
  never fail a registration, approval, payment webhook or workflow
  transition — but every attempt is still recorded.
- `idempotencyKey` prevents duplicate sends for the same logical
  notification (e.g. per service-request + status).

## Security rules

- Brevo credentials only in backend env vars — never in `VITE_*` vars.
- API keys / reset tokens / invitation tokens are never logged.
- Verification + reset + invitation tokens are 256-bit random, stored only
  as SHA-256 hashes, single-use, expiring.
- The webhook rejects unsigned requests with 401 and unknown events with 400.
