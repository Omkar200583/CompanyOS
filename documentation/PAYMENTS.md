# Payments, Invoices & Reconciliation (Razorpay)

Security model: the secret key never leaves the backend; the frontend holds only
`VITE_RAZORPAY_KEY_ID` (public). **An invoice is marked paid only after the
backend verifies a Razorpay HMAC signature server-side** — the browser's success
callback alone is never trusted, and there is no unsigned "record payment" path.

## Checkout flow

1. `POST /payments/order` — backend creates the Razorpay order (amount in
   paise, notes carry `firmId`, purpose, optional `billingLedgerEntryId`).
2. Razorpay Checkout SDK opens in the browser with the public key.
3. The handler response goes to `POST /payments/verify` — the backend recomputes
   `HMAC_SHA256(order_id|payment_id, RAZORPAY_KEY_SECRET)` with a constant-time
   comparison. Invalid signature → `400`, nothing is marked paid.
4. On success the payment event is stored (`eventKey = verify:<paymentId>`,
   idempotent) and, when `billingLedgerEntryId` was supplied, the ledger entry is
   settled with `providerPaymentId` recorded.

## Ledger invoices

`POST /billing/ledger/:id/pay` accepts **either**
- verified Razorpay fields (`razorpay_order_id`, `razorpay_payment_id`,
  `razorpay_signature`) — signature checked server-side, or
- an explicit **admin manual adjustment** with a `reason` (fully audited,
  `billing_ledger.manual_adjustment`).

Anything else → `400`. The customer Invoices page pays through the same verified
checkout (`purpose: 'LEDGER_INVOICE'`); the firm-side ledger view uses the
audited admin adjustment.

## Webhooks (`POST /payments/webhook`)

- Unauthenticated by design; secured by verifying `x-razorpay-signature` =
  HMAC-SHA256 of the **raw request body** against `RAZORPAY_WEBHOOK_SECRET`.
  The raw body is captured by the JSON parser's `verify` hook in `app.ts`.
- Bad/missing signature → `400 INVALID_WEBHOOK_SIGNATURE` (payload not processed).
- Idempotent: `eventKey = webhook:<eventId>` under a unique index — replays
  return `{ ok: true, duplicate: true }` and never double-credit.
- Handled events:
  - `payment.captured` / `order.paid` / `payment.success` → VERIFIED event +
    ledger settle via order notes;
  - `payment.failed` → FAILED event with the provider's `failureReason`;
  - `refund.processed` → REFUNDED event (earlier records for that payment updated);
  - unknown events acknowledged (`200`) so Razorpay stops retrying.
- Without `RAZORPAY_WEBHOOK_SECRET` configured the endpoint returns
  `503 PAYMENT_UNCONFIGURED` rather than accepting unverified payloads.

## Reconciliation (`GET /payments/reconcile`, admin/manager)

Report-only (never mutates state). Uses the exact `providerPaymentId` link:
- `paidNoEvent` — ledger paid with a provider id that has no verified event;
- `paidMissingProof` — ledger paid with **no** provider reference (must always
  be zero in normal operation; manual adjustments intentionally appear here for
  review);
- `eventWithoutPaidLedger` — verified payment whose ledger entry is unsettled;
- `amountMismatches` — event amount ≠ ledger total.

## Failed payments & refunds

`payment.failed` webhooks are persisted with the reason; failed checkout in the
UI shows the provider error and the invoice stays unpaid. Refunds: record status
via `POST /payments/:paymentId/refund` and/or `refund.processed` webhooks.

## What is honestly NOT tested here

Live Razorpay capture needs real API credentials — this sandbox had none. The
full internal path (order → checkout contract → signature verification →
webhook HMAC + idempotency → reconciliation) is covered by automated tests with
locally computed signatures; live provider behaviour must be re-verified with
real keys.
