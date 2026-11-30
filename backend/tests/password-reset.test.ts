/**
 * Password recovery tests. These swap ONLY the User and audit-log persistence
 * for in-memory fakes, so they need no MongoDB; everything else (routes,
 * validation, hashing, JWT middleware, rate limiting) is the real code.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

type FakeUser = Record<string, any> & { save: () => Promise<void> };
const store: FakeUser[] = [];

function makeUser(fields: Record<string, any>): FakeUser {
  const user: FakeUser = {
    _id: `u${store.length + 1}`,
    isActive: true,
    companyId: 'c1',
    firmId: null,
    vendorId: null,
    createdAt: new Date(),
    lastLoginAt: null,
    passwordResetTokenHash: null,
    passwordResetExpiresAt: null,
    passwordChangedAt: null,
    ...fields,
    save: async () => undefined,
  };
  store.push(user);
  return user;
}

vi.mock('../src/models/user.model.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/models/user.model.js')>();
  const fake = {
    findOne: async (q: Record<string, any>) =>
      store.find((u) => {
        if (q.email !== undefined && u.email !== q.email) return false;
        if (q.passwordResetTokenHash !== undefined && u.passwordResetTokenHash !== q.passwordResetTokenHash) return false;
        if (q.passwordResetExpiresAt?.$gt && !(u.passwordResetExpiresAt && u.passwordResetExpiresAt > q.passwordResetExpiresAt.$gt)) return false;
        return true;
      }) ?? null,
    findById: async (id: string) => store.find((u) => u._id === id) ?? null,
  };
  return { ...original, UserModel: fake };
});

vi.mock('../src/models/audit-log.model.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/models/audit-log.model.js')>();
  return { ...original, writeAudit: vi.fn(async () => undefined) };
});

import { createApp } from '../src/app.js';
import { setMailTransport } from '../src/services/mail.service.js';
import { jwtSecret } from '../src/config/env.js';

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const sent: Array<{ to: string; resetUrl: string }> = [];
let app: ReturnType<typeof createApp>;
let ip = '';
let ipCounter = 0;
// Each test uses its own client IP so the per-IP rate limiter does not couple tests.
const post = (path: string, body: unknown) => request(app).post(path).set('X-Forwarded-For', ip).send(body as object);

beforeAll(() => {
  app = createApp();
  setMailTransport({ sendPasswordReset: async (m) => { sent.push({ to: m.to, resetUrl: m.resetUrl }); } });
});

beforeEach(async () => {
  ip = `10.1.0.${++ipCounter}`;
  store.length = 0;
  sent.length = 0;
  makeUser({ name: 'Cora Client', email: 'cora@client.in', role: 'CLIENT_ADMIN', passwordHash: await bcrypt.hash('OldPassw0rd!', 4) });
});

const tokenFrom = (url: string) => new URL(url).searchParams.get('token')!;

describe('forgot-password', () => {
  it('answers identically for known and unknown emails, and only mails real accounts', async () => {
    const unknown = await post('/api/v1/auth/forgot-password', { email: 'nobody@nowhere.in' });
    const known = await post('/api/v1/auth/forgot-password', { email: 'cora@client.in' });
    expect(unknown.status).toBe(200);
    expect(known.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].to).toBe('cora@client.in');
  });

  it('links to the portal that matches the role and stores only a hash of the token', async () => {
    await post('/api/v1/auth/forgot-password', { email: 'cora@client.in' });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(new URL(sent[0].resetUrl).pathname).toBe('/user/reset-password');
    const token = tokenFrom(sent[0].resetUrl);
    const user = store[0];
    expect(user.passwordResetTokenHash).toBe(sha256(token));
    expect(JSON.stringify(user)).not.toContain(token);
    const ttl = user.passwordResetExpiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(29 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(30 * 60 * 1000);
  });

  it('does not mail deactivated accounts', async () => {
    store[0].isActive = false;
    const res = await post('/api/v1/auth/forgot-password', { email: 'cora@client.in' });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(sent).toHaveLength(0);
  });
});

describe('reset-password', () => {
  async function requestToken(): Promise<string> {
    await post('/api/v1/auth/forgot-password', { email: 'cora@client.in' });
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
    return tokenFrom(sent[sent.length - 1].resetUrl);
  }

  it('sets the new password, rejects the old one, and the token works only once', async () => {
    const token = await requestToken();
    const ok = await post('/api/v1/auth/reset-password', { token, password: 'NewPassw0rd!42' });
    expect(ok.status).toBe(200);

    const oldLogin = await post('/api/v1/auth/login', { email: 'cora@client.in', password: 'OldPassw0rd!' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await post('/api/v1/auth/login', { email: 'cora@client.in', password: 'NewPassw0rd!42' });
    expect(newLogin.status).toBe(200);

    const reuse = await post('/api/v1/auth/reset-password', { token, password: 'AnotherPassw0rd!' });
    expect(reuse.status).toBe(400);
  });

  it('rejects an unknown token and an expired token', async () => {
    const bad = await post('/api/v1/auth/reset-password', { token: 'a'.repeat(64), password: 'NewPassw0rd!42' });
    expect(bad.status).toBe(400);

    const token = await requestToken();
    store[0].passwordResetExpiresAt = new Date(Date.now() - 1000);
    const expired = await post('/api/v1/auth/reset-password', { token, password: 'NewPassw0rd!42' });
    expect(expired.status).toBe(400);
  });

  it('rejects weak passwords before touching the token', async () => {
    const token = await requestToken();
    const weak = await post('/api/v1/auth/reset-password', { token, password: 'short' });
    expect(weak.status).toBe(400);
    expect(store[0].passwordResetTokenHash).toBe(sha256(token));
  });

  it('ends sessions issued before the reset but accepts new ones', async () => {
    const oldSession = jwt.sign({ sub: store[0]._id, companyId: 'c1', role: 'CLIENT_ADMIN' }, jwtSecret, { expiresIn: '1d' });
    // Make the pre-reset token demonstrably older than the reset (iat has 1s resolution).
    const backdated = jwt.sign({ sub: store[0]._id, companyId: 'c1', role: 'CLIENT_ADMIN', iat: Math.floor(Date.now() / 1000) - 120 }, jwtSecret, { expiresIn: '1d' });
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${oldSession}`)).status).toBe(200);

    const token = await requestToken();
    await post('/api/v1/auth/reset-password', { token, password: 'NewPassw0rd!42' });

    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${backdated}`)).status).toBe(401);
    const login = await post('/api/v1/auth/login', { email: 'cora@client.in', password: 'NewPassw0rd!42' });
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.token}`)).status).toBe(200);
  });
});

describe('rate limiting', () => {
  it('blocks the 11th recovery request from one client with 429', async () => {
    const results: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      results.push((await post('/api/v1/auth/forgot-password', { email: 'cora@client.in' })).status);
    }
    expect(results.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(results[10]).toBe(429);
  });
});
