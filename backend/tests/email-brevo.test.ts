import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import http from 'node:http';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { resetDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { EmailNotificationModel } from '../src/models/email-notification.model.js';
import { TEMPLATES, renderTemplate } from '../src/services/email/email.templates.js';
import { emailServiceStatus, sendEmail } from '../src/services/email/email.service.js';

/**
 * Brevo email-service integration tests.
 *
 * The Brevo v3 API is emulated by a local HTTP server so the tests are
 * deterministic (no real emails, no real API key). The tests cover
 * configuration validation, provider acceptance vs failure, retries,
 * idempotency, template rendering and webhook authenticity handling.
 */

let app: ReturnType<typeof createApp>;

// --- Mock Brevo API ----------------------------------------------------------

interface MockState {
  /** Status codes to return for consecutive sends; last value repeats. */
  script: number[];
  requests: Array<{ path: string; apiKey: string | null; body: any }>;
}

const mockState: MockState = { script: [], requests: [] };
/** Monotonic message-id counter — must NOT reset between tests or ids collide. */
let mockMessageCounter = 0;
let mockServer: http.Server;
let mockBaseUrl = '';

beforeAll(async () => {
  mockServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      mockState.requests.push({
        path: req.url ?? '',
        apiKey: req.headers['api-key'] as string | null,
        body: raw ? JSON.parse(raw) : null,
      });
      const status = mockState.script.length ? mockState.script.shift()! : mockState.script[0] ?? 201;
      if (status >= 200 && status < 300) {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ messageId: `mock-msg-${++mockMessageCounter}` }));
      } else {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: `mock error ${status}`, code: `mock_${status}` }));
      }
    });
  });
  await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const address = mockServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  mockBaseUrl = `http://127.0.0.1:${port}/v3`;

  // Configure the email service for this test file.
  env.BREVO_API_KEY = 'xkeys-test-not-a-real-key';
  env.BREVO_SENDER_EMAIL = 'no-reply@companyos.test';
  env.BREVO_SENDER_NAME = 'CompanyOS Test';
  env.BREVO_API_BASE_URL = mockBaseUrl;
  env.BREVO_WEBHOOK_SECRET = 'whsec-test-secret';
  env.EMAIL_MAX_ATTEMPTS = 3;
  env.EMAIL_RETRY_BASE_DELAY_MS = 0;
  env.EMAIL_VERIFICATION_REQUIRED = false;

  app = createApp();
  await resetDatabase();
});

afterAll(async () => {
  await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  // Leave a clean, unconfigured state for other test files.
  env.BREVO_API_KEY = '';
  env.BREVO_SENDER_EMAIL = '';
  env.BREVO_WEBHOOK_SECRET = '';
});

beforeEach(() => {
  mockState.script = [];
  mockState.requests = [];
});

/** Wait until the notification reaches one of the expected statuses (bounded). */
async function waitForStatus(notificationId: string, statuses: string[], timeoutMs = 5000): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const doc = await EmailNotificationModel.findOne({ notificationId }).lean();
    if (doc && statuses.includes(doc.status)) return doc;
    await new Promise((r) => setTimeout(r, 25));
  }
  return EmailNotificationModel.findOne({ notificationId }).lean();
}

describe('email service configuration', () => {
  it('reports a fully configured service without leaking the API key', () => {
    const status = emailServiceStatus();
    expect(status.configured).toBe(true);
    expect(status.problems).toEqual([]);
    expect(status.senderEmail).toBe('no-reply@companyos.test');
    expect(JSON.stringify(status)).not.toContain('xkeys-test');
  });

  it('marks a notification FAILED (never SENT) when Brevo is unconfigured', async () => {
    const previousKey = env.BREVO_API_KEY;
    env.BREVO_API_KEY = '';
    try {
      const result = await sendEmail({ to: 'ops@example.com', template: 'WELCOME', props: { name: 'Ops' } });
      expect(result.outcome).toBe('FAILED');
      expect(result.error).toMatch(/not configured/i);
      const record = await EmailNotificationModel.findOne({ notificationId: result.notificationId }).lean();
      expect(record?.status).toBe('FAILED');
      expect(record?.lastError).toMatch(/BREVO_API_KEY/);
      expect(mockState.requests.length).toBe(0);
    } finally {
      env.BREVO_API_KEY = previousKey;
    }
  });
});

describe('sendEmail through the Brevo API', () => {
  it('sends a templated email and records provider acceptance', async () => {
    const result = await sendEmail({
      to: 'client@corp.in',
      toName: 'Client Corp',
      template: 'SERVICE_REQUEST_CONFIRMATION',
      props: { requestTitle: 'GST filing Q1', requestRef: 'REQ-1', requestUrl: 'http://localhost:5173/user/requests' },
      context: { firmId: 'firm1', userId: 'user1', notificationType: 'SERVICE_REQUEST_CONFIRMATION' },
    });

    expect(result.outcome).toBe('SENT');
    expect(result.providerMessageId).toMatch(/^mock-msg-/);

    const record = await EmailNotificationModel.findOne({ notificationId: result.notificationId }).lean();
    expect(record?.status).toBe('SENT');
    expect(record?.template).toBe('SERVICE_REQUEST_CONFIRMATION');
    expect(record?.recipient).toBe('client@corp.in');
    expect(record?.providerMessageId).toBe(result.providerMessageId);
    expect(record?.sentAt).toBeTruthy();

    expect(mockState.requests.length).toBe(1);
    const sentBody = mockState.requests[0].body;
    expect(mockState.requests[0].apiKey).toBe('xkeys-test-not-a-real-key');
    expect(sentBody.sender.email).toBe('no-reply@companyos.test');
    expect(sentBody.to[0].email).toBe('client@corp.in');
    expect(sentBody.htmlContent).toContain('CompanyOS');
    expect(sentBody.textContent.length).toBeGreaterThan(10);
    expect(sentBody.subject).toContain('GST filing Q1');
  });

  it('suppresses invalid recipients before contacting the provider', async () => {
    const result = await sendEmail({ to: 'not-an-email', template: 'WELCOME', props: { name: 'X' } });
    expect(result.outcome).toBe('SUPPRESSED');
    expect(mockState.requests.length).toBe(0);
  });

  it('marks provider 4xx rejections FAILED without retrying', async () => {
    mockState.script = [400];
    const result = await sendEmail({ to: 'bounce@corp.in', template: 'WELCOME', props: { name: 'B' } });
    expect(result.outcome).toBe('FAILED');
    const record = await EmailNotificationModel.findOne({ notificationId: result.notificationId }).lean();
    expect(record?.attempts).toBe(1);
    expect(record?.lastError).toContain('400');
    expect(mockState.requests.length).toBe(1);
  });

  it('retries retryable 5xx failures and succeeds on a later attempt', async () => {
    mockState.script = [500, 500, 201];
    const result = await sendEmail({ to: 'flaky@corp.in', template: 'WELCOME', props: { name: 'F' } });
    expect(['RETRYING', 'SENT']).toContain(result.outcome);
    const record = await waitForStatus(result.notificationId, ['SENT']);
    expect(record?.status).toBe('SENT');
    expect(record?.attempts).toBe(3);
    expect(mockState.requests.length).toBe(3);
  });

  it('does not resend a notification with the same idempotency key', async () => {
    const key = `idem-${crypto.randomUUID()}`;
    const first = await sendEmail({ to: 'dup@corp.in', template: 'WELCOME', props: { name: 'D' }, idempotencyKey: key });
    expect(first.outcome).toBe('SENT');
    const second = await sendEmail({ to: 'dup@corp.in', template: 'WELCOME', props: { name: 'D' }, idempotencyKey: key });
    expect(second.outcome).toBe('DUPLICATE');
    expect(mockState.requests.length).toBe(1);
  });
});

describe('Brevo webhook handling', () => {
  const bodyOf = (event: string, messageId: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ event, 'message-id': messageId, ts: Math.floor(Date.now() / 1000), ...extra });

  async function seedSentNotification(): Promise<string> {
    const result = await sendEmail({ to: 'webhook@corp.in', template: 'INVOICE_ISSUED', props: { invoiceNumber: 'INV-1', amount: '₹100.00', invoiceUrl: 'http://localhost:5173/user/invoices' } });
    return result.providerMessageId ?? '';
  }

  function sign(payload: string): string {
    return crypto.createHmac('sha256', env.BREVO_WEBHOOK_SECRET).update(Buffer.from(payload)).digest('hex');
  }

  it('rejects the webhook when no secret is configured', async () => {
    const previous = env.BREVO_WEBHOOK_SECRET;
    env.BREVO_WEBHOOK_SECRET = '';
    try {
      const res = await request(app).post('/api/v1/email/webhook').send({ event: 'delivered' });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('WEBHOOK_DISABLED');
    } finally {
      env.BREVO_WEBHOOK_SECRET = previous;
    }
  });

  it('rejects unsigned / wrongly signed deliveries', async () => {
    const res = await request(app)
      .post('/api/v1/email/webhook')
      .set('X-Brevo-Signature', 'deadbeef')
      .set('Content-Type', 'application/json')
      .send(bodyOf('delivered', 'unknown'));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('WEBHOOK_UNAUTHORIZED');
  });

  it('accepts a validly signed delivered event and records confirmed delivery', async () => {
    const messageId = await seedSentNotification();
    const payload = bodyOf('delivered', messageId);
    const res = await request(app)
      .post('/api/v1/email/webhook')
      .set('X-Brevo-Signature', sign(payload))
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(true);
    const record = await EmailNotificationModel.findOne({ providerMessageId: messageId }).lean();
    console.log('DEBUG-DELIVERED', messageId, JSON.stringify(res.body), JSON.stringify(record));
    expect(record?.deliveredAt).toBeTruthy();
    expect(record?.status).toBe('SENT');
  });

  it('marks hard bounces FAILED with the bounce reason', async () => {
    const messageId = await seedSentNotification();
    const payload = bodyOf('hard_bounce', messageId, { reason: 'smtp; 550 user unknown' });
    const res = await request(app)
      .post('/api/v1/email/webhook')
      .set('X-Mailin-Signature', sign(payload))
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(200);
    const record = await EmailNotificationModel.findOne({ providerMessageId: messageId }).lean();
    expect(record?.status).toBe('FAILED');
    expect(record?.bouncedAt).toBeTruthy();
    expect(record?.bounceReason).toContain('550');
  });

  it('accepts the ?token= URL-secret alternative and unknown message ids gracefully', async () => {
    const payload = bodyOf('delivered', `no-such-${crypto.randomUUID()}`);
    const res = await request(app)
      .post(`/api/v1/email/webhook?token=${encodeURIComponent(env.BREVO_WEBHOOK_SECRET)}`)
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(200);
    expect(res.body.matched).toBe(false);
  });

  it('rejects unknown event names', async () => {
    const payload = JSON.stringify({ event: 'alien_event', 'message-id': 'x' });
    const res = await request(app)
      .post('/api/v1/email/webhook')
      .set('X-Brevo-Signature', sign(payload))
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(400);
  });
});

describe('template catalog', () => {
  it('renders every registered template with subject, html and text', () => {
    const sampleProps: Record<string, Record<string, unknown>> = {
      VERIFY_EMAIL: { verifyUrl: 'https://x/verify-email?token=abc', expiresInMinutes: 60 },
      PASSWORD_RESET: { resetUrl: 'https://x/reset-password?token=abc', expiresInMinutes: 30 },
      INVITATION: { inviteUrl: 'https://x/accept-invitation?token=abc', firmName: 'Firm', roleLabel: 'Manager', expiresInMinutes: 10080 },
      WELCOME: { loginUrl: 'https://x/', name: 'A' },
      SERVICE_REQUEST_CONFIRMATION: { requestTitle: 'T', requestRef: 'R1', requestUrl: 'https://x/user/requests' },
      PAYMENT_CONFIRMATION: { amount: '₹10', paymentUrl: 'https://x/user/payments' },
    };
    const fallbackProps = { url: 'https://x/', name: 'A', title: 'T' };
    for (const [name, builder] of Object.entries(TEMPLATES)) {
      const props = sampleProps[name] ?? fallbackProps;
      const rendered = renderTemplate(name, builder(props) && props);
      expect(rendered.subject.length).toBeGreaterThan(3, name);
      expect(rendered.html).toContain('<html');
      expect(rendered.html).toContain('CompanyOS');
      expect(rendered.text.length).toBeGreaterThan(5, name);
    }
  });

  it('escapes user-provided values to prevent HTML injection in emails', () => {
    const rendered = renderTemplate('SERVICE_REQUEST_CONFIRMATION', {
      requestTitle: '<script>alert(1)</script>',
      requestRef: 'R1',
      requestUrl: 'https://x/user/requests',
    });
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });
});
