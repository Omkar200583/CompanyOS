import { api, getToken, getBaseUrl } from '../api.js';

/**
 * Razorpay payment frontend.
 *
 * Security model (mirrors the required backend contract):
 *  - Only the PUBLIC key id (`VITE_RAZORPAY_KEY_ID`) ever reaches the browser.
 *    The secret key lives on the backend and is used there to create orders
 *    and verify signatures.
 *  - The Razorpay `handler()` callback is untrusted input. The ONLY accepted
 *    success path is: handler → `POST /payments/verify` on the backend →
 *    backend re-computes the HMAC signature with the secret → returns the
 *    verified payment. Until that response arrives a payment stays in
 *    `verifying` state and is never displayed as successful.
 *  - No transaction ids, receipts or "paid" states are fabricated client-side.
 */

export const RAZORPAY_KEY_ID =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_RAZORPAY_KEY_ID) || '';

export const RAZORPAY_SDK_URL = 'https://checkout.razorpay.com/v1/checkout.js';

let sdkPromise = null;

/** Loads the official Razorpay Checkout SDK once; resolves to `window.Razorpay`. */
export function loadRazorpaySdk() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Razorpay SDK requires a browser'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = RAZORPAY_SDK_URL;
    s.async = true;
    s.onload = () =>
      window.Razorpay
        ? resolve(window.Razorpay)
        : reject(new Error('Razorpay SDK loaded but window.Razorpay is unavailable'));
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error('Could not load the Razorpay Checkout SDK. Check your network.'));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

/** Deterministic ordering fee in paise: 2% + GST of the order amount, capped at ₹20,000. */
export function computeFeePaise(amountPaise) {
  const pct = Math.round(amountPaise * 0.02);
  const fee = Math.round(pct * 1.18); // 18% GST on the fee
  return Math.min(fee, 2000000);
}

export const paymentsApi = {
  /**
   * Ask the backend to create a Razorpay order (server holds the secret key).
   * Expected response: `{ order: { id, amount, currency, receipt } , ... }`
   */
  createOrder: (body) =>
    api('/payments/order', {
      method: 'POST',
      body: {
        purpose: body.purpose, // 'SERVICE_PURCHASE' | 'SUBSCRIPTION' | 'LEDGER_INVOICE'
        serviceId: body.serviceId ?? undefined,
        subscriptionId: body.subscriptionId ?? undefined,
        billingLedgerEntryId: body.billingLedgerEntryId ?? undefined,
        amountPaise: Math.round(Number(body.amountPaise)), // integer paise, server re-validates
        notes: body.notes || {},
      },
    }),

  /**
   * Submit the Razorpay callback for SERVER-SIDE signature verification.
   * The result of this call — not the JS callback — decides success.
   * `billingLedgerEntryId` (optional) lets the backend settle the matching
   * subscription invoice in the same verified transaction.
   */
  verify: (payload) =>
    api('/payments/verify', {
      method: 'POST',
      body: {
        razorpay_order_id: payload.razorpay_order_id,
        razorpay_payment_id: payload.razorpay_payment_id,
        razorpay_signature: payload.razorpay_signature,
        billingLedgerEntryId: payload.billingLedgerEntryId ?? undefined,
      },
    }),

  /** Payment history for the current user/tenant. */
  list: (params = {}) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    if (params.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return api('/payments' + (qs ? '?' + qs : '')).then((r) => r.payments || []);
  },

  /** Single payment with transaction details + invoice metadata. */
  get: (paymentId) => api('/payments/' + encodeURIComponent(paymentId)).then((r) => r.payment),

  /** Request a refund; the backend returns the refund status from Razorpay. */
  requestRefund: (paymentId, reason) =>
    api('/payments/' + encodeURIComponent(paymentId) + '/refund', {
      method: 'POST',
      body: { reason: reason || undefined },
    }).then((r) => r.payment || r.refund || r),
};

/** Billing-ledger invoice download helper kept beside the payment flow it feeds. */
export async function downloadInvoicePdf(paymentId) {
  const base = getBaseUrl();
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = 'Bearer ' + token;
  const resp = await fetch(base + '/payments/' + encodeURIComponent(paymentId) + '/invoice.pdf', { headers });
  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new Error(errData?.error?.message || errData?.error || 'Invoice download failed (' + resp.status + ')');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'companyos-invoice-' + paymentId + '.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Full checkout flow used by the UI:
 *  1. backend order creation  2. Razorpay SDK  3. customer pays
 *  4. backend signature verification  5. verified payment returned.
 * `onState(state, data)` receives: 'creating' | 'checkout' | 'verifying' |
 * 'verified' | 'failed' | 'cancelled' | 'sdk-error'.
 */
export async function runCheckout({ purchase, profile, onState }) {
  const emit = (state, data) => {
    if (onState) onState(state, data);
    return { state, data };
  };

  if (!RAZORPAY_KEY_ID) {
    return emit('sdk-error', {
      message:
        'VITE_RAZORPAY_KEY_ID is not configured for this build. Add the public key id to .env — the secret key stays on the backend.',
    });
  }

  try {
    onState && onState('creating');
    const orderRes = await paymentsApi.createOrder(purchase);
    const order = orderRes.order || orderRes;
    if (!order || !order.id) throw new Error('Backend did not return a Razorpay order id');

    const RazorpayCtor = await loadRazorpaySdk();

    const outcome = await new Promise((resolve) => {
      const rzp = new RazorpayCtor({
        key: RAZORPAY_KEY_ID, // public key id only
        amount: order.amount, // integer paise from the server-created order
        currency: order.currency || 'INR',
        order_id: order.id,
        name: 'CompanyOS',
        description: purchase.description || 'CompanyOS service purchase',
        prefill: {
          name: (profile && profile.name) || '',
          email: (profile && profile.email) || '',
        },
        notes: order.notes || purchase.notes || {},
        theme: { color: '#2563EB' },
        modal: { ondismiss: () => resolve({ dismissed: true }) },
        handler: (response) => resolve({ response }),
      });
      rzp.on('payment.failed', (rsp) => resolve({ failed: rsp && rsp.error }));
      onState && onState('checkout');
      rzp.open();
    });

    if (!outcome || outcome.dismissed) return emit('cancelled');
    if (outcome.failed) return emit('failed', outcome.failed);

    // Untrusted callback → server-side verification is the only success path.
    onState && onState('verifying');
    try {
      const verified = await paymentsApi.verify({ ...outcome.response, billingLedgerEntryId: purchase.billingLedgerEntryId });
      const payment = verified.payment || verified;
      return emit('verified', { verify: verified, payment });
    } catch (e) {
      return emit('failed', { message: e.message || 'Backend signature verification failed', cause: e });
    }
  } catch (e) {
    if (e && /load the Razorpay Checkout SDK/.test(e.message)) return emit('sdk-error', { message: e.message });
    return emit('failed', { message: e.message || 'Payment could not be initiated', cause: e });
  }
}
