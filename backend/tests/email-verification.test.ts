import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { createApp } from '../src/app.js';
import { resetDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { UserModel } from '../src/models/user.model.js';
import { EmailNotificationModel } from '../src/models/email-notification.model.js';

/**
 * Email-verification lifecycle tests: token security (hashed, single-use,
 * expiring), resend limits + enumeration safety, and the optional login gate
 * (EMAIL_VERIFICATION_REQUIRED).
 *
 * Brevo is left UNCONFIGURED on purpose: registration must still succeed, the
 * verification attempt must be recorded honestly (not faked as sent), and the
 * token lifecycle is exercised directly through the stored hash.
 */

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
let app: ReturnType<typeof createApp>;
let ipCounter = 0;
const ip = () => `10.5.${Math.floor(++ipCounter / 250) % 250}.${ipCounter % 250}`;
const post = (path: string, body?: object) =>
  request(app).post(path).set('X-Forwarded-For', ip()).send(body ?? {});

beforeAll(async () => {
  // Keep Brevo unconfigured for the whole file: honest FAILED tracking.
  env.BREVO_API_KEY = '';
  env.BREVO_SENDER_EMAIL = '';
  env.EMAIL_VERIFICATION_REQUIRED = false;
  env.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES = 60;
  env.EMAIL_VERIFICATION_RESEND_COOLDOWN_MINUTES = 10;
  app = createApp();
  await resetDatabase();
});

afterAll(() => {
  env.EMAIL_VERIFICATION_REQUIRED = false;
});

async function registerUser(email: string) {
  const res = await post('/api/v1/auth/register', {
    name: 'Verify Tester',
    email,
    password: 'Passw0rd!123',
  });
  expect(res.status).toBe(201);
  return res.body;
}

describe('POST /auth/register sends the verification email', () => {
  it('creates the account unverified and records the verification email honestly', async () => {
    const body = await registerUser(`verify-${crypto.randomUUID()}@example.com`);
    expect(body.emailVerificationSent).toBe(false); // Brevo unconfigured → NOT sent
    const user = await UserModel.findOne({ email: body.user.email }).lean();
    expect(user?.emailVerified).toBe(false);
    const record = await EmailNotificationModel.findOne({ recipient: body.user.email, template: 'VERIFY_EMAIL' }).lean();
    expect(record).toBeTruthy();
    expect(record?.status).toBe('FAILED'); // honest state: not sent, not faked
    expect(record?.lastError).toMatch(/not configured/i);
  });

  it('never stores the raw verification token, only its hash', async () => {
    const body = await registerUser(`verify-hash-${crypto.randomUUID()}@example.com`);
    const raw = JSON.stringify(body);
    // The response contains the JWT only — no token material beyond it.
    expect(raw).not.toContain('verificationToken');
    const user = await UserModel.findOne({ email: body.user.email }).lean();
    expect(user?.emailVerificationTokenHash).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('POST /auth/verify-email consumes the token', () => {
  it('verifies a valid token, clears it, and rejects reuse', async () => {
    const email = `verify-use-${crypto.randomUUID()}@example.com`;
    const body = await registerUser(email);
    const token = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.emailVerificationTokenHash = sha256(token);
    user!.emailVerificationExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await user!.save();

    const ok = await post('/api/v1/auth/verify-email', { token });
    expect(ok.status).toBe(200);
    const verified = await UserModel.findOne({ email }).lean();
    expect(verified?.emailVerified).toBe(true);
    expect(verified?.emailVerificationTokenHash).toBeNull();

    const reuse = await post('/api/v1/auth/verify-email', { token });
    expect(reuse.status).toBe(400);
  });

  it('rejects expired tokens', async () => {
    const email = `verify-exp-${crypto.randomUUID()}@example.com`;
    await registerUser(email);
    const token = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.emailVerificationTokenHash = sha256(token);
    user!.emailVerificationExpiresAt = new Date(Date.now() - 1000);
    await user!.save();

    const res = await post('/api/v1/auth/verify-email', { token });
    expect(res.status).toBe(400);
    const after = await UserModel.findOne({ email }).lean();
    expect(after?.emailVerified).toBe(false);
  });

  it('rejects unknown tokens without leaking account information', async () => {
    const res = await post('/api/v1/auth/verify-email', { token: crypto.randomBytes(32).toString('hex') });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/invalid or has expired/i);
  });
});

describe('POST /auth/resend-verification', () => {
  it('answers generically for unknown addresses (no enumeration)', async () => {
    const res = await post('/api/v1/auth/resend-verification', { email: `ghost-${crypto.randomUUID()}@example.com` });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If your account still needs verification/);
    expect(res.body.emailSent).toBeUndefined();
  });

  it('answers generically for already-verified accounts and does not email again', async () => {
    const email = `verify-done-${crypto.randomUUID()}@example.com`;
    await registerUser(email);
    await UserModel.updateOne({ email }, { $set: { emailVerified: true } });
    const res = await post('/api/v1/auth/resend-verification', { email });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/If your account still needs verification/);
    const emails = await EmailNotificationModel.countDocuments({ recipient: email, template: 'VERIFY_EMAIL' });
    expect(emails).toBe(1); // only the original (failed) registration attempt
  });

  it('sends for unverified accounts and enforces the resend cooldown', async () => {
    const email = `verify-cool-${crypto.randomUUID()}@example.com`;
    await registerUser(email);
    // Registration just sent a verification email → an immediate resend is throttled.
    const immediate = await post('/api/v1/auth/resend-verification', { email });
    expect(immediate.status).toBe(429);
    expect(immediate.body.error.code).toBe('VERIFICATION_COOLDOWN');
    expect(immediate.body.error.details.retryAfter).toBeGreaterThan(0);

    // After the cooldown has passed (simulated by clearing the last-sent time) it works again.
    await UserModel.updateOne({ email }, { $set: { emailVerificationLastSentAt: null } });
    const first = await post('/api/v1/auth/resend-verification', { email });
    expect(first.status).toBe(200);
    const user = await UserModel.findOne({ email }).lean();
    expect(user?.emailVerificationLastSentAt).toBeTruthy();

    const second = await post('/api/v1/auth/resend-verification', { email });
    expect(second.status).toBe(429);
  });
});

describe('EMAIL_VERIFICATION_REQUIRED login gate', () => {
  it('rejects unverified logins with 403 EMAIL_NOT_VERIFIED when enabled, allows after verification', async () => {
    const email = `verify-gate-${crypto.randomUUID()}@example.com`;
    const body = await registerUser(email);
    env.EMAIL_VERIFICATION_REQUIRED = true;
    try {
      const blocked = await post('/api/v1/auth/login', { email, password: 'Passw0rd!123' });
      expect(blocked.status).toBe(403);
      expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      const token = crypto.randomBytes(32).toString('hex');
      const user = await UserModel.findOne({ email });
      user!.emailVerificationTokenHash = sha256(token);
      user!.emailVerificationExpiresAt = new Date(Date.now() + 3600_000);
      await user!.save();
      const verify = await post('/api/v1/auth/verify-email', { token });
      expect(verify.status).toBe(200);

      const allowed = await post('/api/v1/auth/login', { email, password: 'Passw0rd!123' });
      expect(allowed.status).toBe(200);
      expect(allowed.body.token).toBeTypeOf('string');
    } finally {
      env.EMAIL_VERIFICATION_REQUIRED = false;
    }
  });

  it('never leaks verification state when the password is wrong (generic 401)', async () => {
    const email = `verify-safe-${crypto.randomUUID()}@example.com`;
    await registerUser(email);
    env.EMAIL_VERIFICATION_REQUIRED = true;
    try {
      const res = await post('/api/v1/auth/login', { email, password: 'WrongPassword!' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    } finally {
      env.EMAIL_VERIFICATION_REQUIRED = false;
    }
  });

  it('staff approval flow is unaffected: pending accounts still get ACCOUNT_PENDING_APPROVAL', async () => {
    const firm = await post('/api/v1/auth/register', {
      name: 'Gate Firm',
      email: `gate-firm-${crypto.randomUUID()}@example.com`,
      password: 'Passw0rd!123',
    });
    expect(firm.status).toBe(201);
    env.EMAIL_VERIFICATION_REQUIRED = true;
    try {
      const pending = await UserModel.create({
        name: 'Pending Person',
        email: `pending-${crypto.randomUUID()}@example.com`,
        passwordHash: await bcrypt.hash('Passw0rd!123', 4),
        role: 'accountant',
        companyId: firm.body.user.companyId,
        firmId: firm.body.user.companyId,
        isActive: false,
        accessStatus: 'PENDING',
        emailVerified: false,
      });
      const res = await post('/api/v1/auth/login', { email: pending.email, password: 'Passw0rd!123' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');
    } finally {
      env.EMAIL_VERIFICATION_REQUIRED = false;
    }
  });
});
