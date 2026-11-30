import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Payments frontend contract tests: backend order creation, server-side
 * signature verification as the only success path, SDK loading, history.
 */

const ORDER = {
  ok: true,
  order: { id: 'order_test123', amount: 500000, currency: 'INR', receipt: 'rcpt_1' },
};

const VERIFIED = {
  ok: true,
  payment: {
    id: 'pay_1',
    status: 'verified',
    razorpayPaymentId: 'pay_test123',
    razorpayOrderId: 'order_test123',
    amountPaise: 500000,
    invoiceNumber: 'INV-2026-001',
  },
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('payments service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    // Key id must be present for checkout to start.
    import.meta.env.VITE_RAZORPAY_KEY_ID = 'rzp_test_key';
  });

  it('createOrder posts purpose/amount to /payments/order', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(ORDER));
    const { paymentsApi } = await import('../src/services/payments.service.js');

    const r = await paymentsApi.createOrder({
      purpose: 'SERVICE_PURCHASE',
      serviceId: 'svc1',
      amountPaise: 500000,
      notes: { serviceName: 'GST filing' },
    });

    expect(r.order.id).toBe('order_test123');
    const [url, opts] = spy.mock.calls[0];
    expect(String(url)).toContain('/payments/order');
    expect(opts.method).toBe('POST');
    const body = JSON.parse(opts.body);
    expect(body.purpose).toBe('SERVICE_PURCHASE');
    expect(body.amountPaise).toBe(500000);
    expect(body.serviceId).toBe('svc1');
  });

  it('verify sends the three razorpay callback fields for server-side signature check', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(VERIFIED));
    const { paymentsApi } = await import('../src/services/payments.service.js');

    const r = await paymentsApi.verify({
      razorpay_order_id: 'order_test123',
      razorpay_payment_id: 'pay_test123',
      razorpay_signature: 'abc',
    });

    expect(r.payment.status).toBe('verified');
    const [url, opts] = spy.mock.calls[0];
    expect(String(url)).toContain('/payments/verify');
    expect(JSON.parse(opts.body)).toEqual({
      razorpay_order_id: 'order_test123',
      razorpay_payment_id: 'pay_test123',
      razorpay_signature: 'abc',
    });
  });

  it('list() reads /payments and unwraps the payments array', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ ok: true, payments: [{ id: 'p1', status: 'verified', amountPaise: 100 }] }),
    );
    const { paymentsApi } = await import('../src/services/payments.service.js');
    const list = await paymentsApi.list({ status: 'verified' });
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('p1');
  });

  it('checkout reports failed (never success) when backend verification rejects', async () => {
    const openMock = vi.fn();
    class FakeRazorpay {
      constructor(opts) {
        this.opts = opts;
      }
      on(_evt, cb) {
        this._cb = cb;
      }
      open() {
        openMock();
        // Simulate the SDK success callback with a signature the backend rejects.
        this.opts.handler({
          razorpay_order_id: 'order_test123',
          razorpay_payment_id: 'pay_test123',
          razorpay_signature: 'tampered',
        });
      }
    }
    window.Razorpay = FakeRazorpay;

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) => {
        if (String(url).endsWith('/payments/order')) return jsonResponse(ORDER);
        if (String(url).endsWith('/payments/verify'))
          return jsonResponse({ error: { code: 'SIGNATURE_MISMATCH', message: 'Signature verification failed' } }, 400);
        return jsonResponse({});
      });

    const { runCheckout } = await import('../src/services/payments.service.js');
    const states = [];
    const res = await runCheckout({
      purchase: { purpose: 'SERVICE_PURCHASE', amountPaise: 500000 },
      profile: { name: 'Asha', email: 'a@b.in' },
      onState: (s) => states.push(s),
    });

    expect(res.state).toBe('failed');
    expect(states).toContain('creating');
    expect(states).toContain('verifying');
    expect(states).not.toContain('verified');
    expect(fetchMock).toHaveBeenCalled();
    delete window.Razorpay;
  });

  it('checkout reaches verified only through backend verification', async () => {
    class FakeRazorpay {
      constructor(opts) {
        this.opts = opts;
      }
      on() {}
      open() {
        this.opts.handler({
          razorpay_order_id: 'order_test123',
          razorpay_payment_id: 'pay_test123',
          razorpay_signature: 'valid',
        });
      }
    }
    window.Razorpay = FakeRazorpay;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/payments/order')) return jsonResponse(ORDER);
      if (String(url).endsWith('/payments/verify')) return jsonResponse(VERIFIED);
      return jsonResponse({});
    });

    const { runCheckout } = await import('../src/services/payments.service.js');
    const res = await runCheckout({
      purchase: { purpose: 'SERVICE_PURCHASE', amountPaise: 500000 },
      profile: null,
      onState: () => {},
    });

    expect(res.state).toBe('verified');
    expect(res.data.payment.razorpayPaymentId).toBe('pay_test123');
    expect(res.data.payment.invoiceNumber).toBe('INV-2026-001');
    delete window.Razorpay;
  });

  it('checkout refuses to start without a configured public key id', async () => {
    import.meta.env.VITE_RAZORPAY_KEY_ID = '';
    vi.resetModules();
    const { runCheckout } = await import('../src/services/payments.service.js');
    const res = await runCheckout({ purchase: { purpose: 'X', amountPaise: 100 }, profile: null, onState: () => {} });
    expect(res.state).toBe('sdk-error');
    expect(String(res.data.message)).toContain('VITE_RAZORPAY_KEY_ID');
  });
});
