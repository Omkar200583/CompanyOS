import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { resetDatabase } from './setup.js';
import { EmailNotificationModel } from '../src/models/email-notification.model.js';

/**
 * Password-change tests: current-password verification, session invalidation,
 * validation rules and the Brevo confirmation notification (recorded honestly
 * as FAILED while Brevo is unconfigured — never faked as sent).
 */

let app: ReturnType<typeof createApp>;
let ipCounter = 0;
const ip = () => `10.6.${Math.floor(++ipCounter / 250) % 250}.${ipCounter % 250}`;
const post = (path: string, body?: object, token?: string) => {
  const req = request(app).post(path).set('X-Forwarded-For', ip());
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body ?? {});
};

beforeAll(async () => {
  app = createApp();
  await resetDatabase();
});

async function registerAndLogin(prefix: string) {
  const email = `${prefix}-${crypto.randomUUID()}@example.com`;
  const reg = await post('/api/v1/auth/register', { name: `${prefix} User`, email, password: 'OldPassw0rd!' });
  expect(reg.status).toBe(201);
  return { email, token: reg.body.token as string, userId: reg.body.user.id as string };
}

describe('POST /auth/change-password', () => {
  it('requires authentication', async () => {
    const res = await post('/api/v1/auth/change-password', { currentPassword: 'a', newPassword: 'b' });
    expect(res.status).toBe(401);
  });

  it('rejects a wrong current password and changes nothing', async () => {
    const { email, token } = await registerAndLogin('chg-wrong');
    const res = await post('/api/v1/auth/change-password', { currentPassword: 'DefinitelyWrong!', newPassword: 'NewPassw0rd!' }, token);
    expect(res.status).toBe(401);
    const login = await post('/api/v1/auth/login', { email, password: 'OldPassw0rd!' });
    expect(login.status).toBe(200);
  });

  it('rejects weak new passwords with validation details', async () => {
    const { token } = await registerAndLogin('chg-weak');
    const res = await post('/api/v1/auth/change-password', { currentPassword: 'OldPassw0rd!', newPassword: 'short' }, token);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects reusing the same password', async () => {
    const { token } = await registerAndLogin('chg-same');
    const res = await post('/api/v1/auth/change-password', { currentPassword: 'OldPassw0rd!', newPassword: 'OldPassw0rd!' }, token);
    expect(res.status).toBe(400);
  });

  it('changes the password, invalidates sessions issued before the change, notifies via Brevo', async () => {
    const { email, token } = await registerAndLogin('chg-ok');

    const res = await post('/api/v1/auth/change-password', { currentPassword: 'OldPassw0rd!', newPassword: 'NewPassw0rd!' }, token);
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/Password updated/);

    // Old JWT must be rejected now (passwordChangedAt session invalidation).
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(401);

    // New password works; the old one does not.
    const oldLogin = await post('/api/v1/auth/login', { email, password: 'OldPassw0rd!' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await post('/api/v1/auth/login', { email, password: 'NewPassw0rd!' });
    expect(newLogin.status).toBe(200);

    // Confirmation notification persisted through the centralized email service.
    const record = await EmailNotificationModel.findOne({ recipient: email, template: 'PASSWORD_CHANGED' }).lean();
    expect(record).toBeTruthy();
    expect(record?.status).toBe('FAILED'); // Brevo unconfigured in tests: honest failure, not fake success
  });
});
