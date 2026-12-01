import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { resetDatabase } from './setup.js';
import { bootstrapCompany } from './helpers.js';
import { env } from '../src/config/env.js';
import { UserModel } from '../src/models/user.model.js';
import { VendorModel } from '../src/models/vendor.model.js';
import { EmailNotificationModel } from '../src/models/email-notification.model.js';

/**
 * Invitation flow tests (admin invites staff / customer / vendor into their
 * own firm): RBAC on the invite endpoint, tenant-scoped vendor validation,
 * single-use expiring tokens and honest Brevo tracking.
 */

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
let app: ReturnType<typeof createApp>;
let ipCounter = 0;
const ip = () => `10.7.${Math.floor(++ipCounter / 250) % 250}.${ipCounter % 250}`;
const post = (path: string, body?: object, token?: string) => {
  const req = request(app).post(path).set('X-Forwarded-For', ip());
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body ?? {});
};

beforeAll(async () => {
  env.BREVO_API_KEY = '';
  env.BREVO_SENDER_EMAIL = '';
  app = createApp();
  await resetDatabase();
});

async function setupFirm(prefix: string): Promise<{ adminToken: string; companyId: string; managerToken: string }> {
  const ctx = await bootstrapCompany(prefix);
  return { adminToken: ctx.adminToken, companyId: ctx.companyId, managerToken: ctx.managerToken };
}

describe('POST /users/invite', () => {
  it('creates an inactive invited member and records the invitation email', async () => {
    const { adminToken } = await setupFirm('inv-staff');
    const email = `staff-${crypto.randomUUID()}@example.com`;
    const res = await post('/api/v1/users/invite', { name: 'Invited Manager', email, role: 'manager' }, adminToken);
    expect(res.status).toBe(201);
    expect(res.body.user.isActive).toBe(false);
    expect(res.body.user.role).toBe('manager');
    // Brevo unconfigured → honest failure tracking, no fake success.
    expect(res.body.emailSent).toBe(false);
    const record = await EmailNotificationModel.findOne({ recipient: email, template: 'MANAGER_INVITATION' }).lean();
    expect(record).toBeTruthy();
    expect(record?.status).toBe('FAILED');
    const user = await UserModel.findOne({ email }).lean();
    expect(user?.invitationTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(user?.isActive).toBe(false);
    expect(user?.emailVerified).toBe(false);
  });

  it('is admin-only (RBAC)', async () => {
    const { managerToken } = await setupFirm('inv-rbac');
    const res = await post('/api/v1/users/invite', { name: 'Nope', email: `x-${crypto.randomUUID()}@example.com`, role: 'viewer' }, managerToken);
    expect(res.status).toBe(403);
  });

  it('blocks duplicate emails', async () => {
    const { adminToken } = await setupFirm('inv-dup');
    const email = `dup-${crypto.randomUUID()}@example.com`;
    const first = await post('/api/v1/users/invite', { name: 'First', email, role: 'accountant' }, adminToken);
    expect(first.status).toBe(201);
    const second = await post('/api/v1/users/invite', { name: 'Second', email, role: 'viewer' }, adminToken);
    expect(second.status).toBe(409);
  });

  it('rejects vendor invitations without a vendor organization in the inviting firm', async () => {
    const { adminToken } = await setupFirm('inv-vendor');
    const res = await post('/api/v1/users/invite', { name: 'Vendor Person', email: `v-${crypto.randomUUID()}@example.com`, role: 'VENDOR' }, adminToken);
    expect(res.status).toBe(400);
  });

  it('rejects vendor invitations pointing at another firm\'s vendor (cross-tenant)', async () => {
    const firmA = await setupFirm('inv-vx-a');
    const firmB = await setupFirm('inv-vx-b');
    const vendor = await VendorModel.create({ companyId: firmA.companyId, name: `Vendor A ${crypto.randomUUID()}`, gstin: null });
    const res = await post(
      '/api/v1/users/invite',
      { name: 'Vendor Person', email: `v-${crypto.randomUUID()}@example.com`, role: 'VENDOR', vendorId: String(vendor._id) },
      firmB.adminToken,
    );
    expect(res.status).toBe(400);
  });
});

describe('POST /auth/accept-invitation', () => {
  it('activates the account, sets the password, proves the email and issues a session', async () => {
    const { adminToken } = await setupFirm('inv-acc');
    const email = `accept-${crypto.randomUUID()}@example.com`;
    const invite = await post('/api/v1/users/invite', { name: 'Accept Tester', email, role: 'CLIENT_ADMIN' }, adminToken);
    expect(invite.status).toBe(201);

    // Craft the invitation token path via the stored hash (email delivery is mocked away).
    const rawToken = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.invitationTokenHash = sha256(rawToken);
    user!.invitationExpiresAt = new Date(Date.now() + 3600_000);
    await user!.save();

    const accept = await post('/api/v1/auth/accept-invitation', { token: rawToken, password: 'ChosenPassw0rd!' });
    expect(accept.status).toBe(200);
    expect(accept.body.token).toBeTypeOf('string');
    expect(accept.body.user.isActive).toBe(true);
    expect(accept.body.user.emailVerified).toBe(true);

    // Sign-in works, and the role comes from the backend (no self-selection).
    const login = await post('/api/v1/auth/login', { email, password: 'ChosenPassw0rd!' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('CLIENT_ADMIN');
    expect(login.body.user.companyId).toBeTruthy();
  });

  it('rejects reuse after acceptance', async () => {
    const { adminToken } = await setupFirm('inv-reuse');
    const email = `reuse-${crypto.randomUUID()}@example.com`;
    await post('/api/v1/users/invite', { name: 'Reuse Tester', email, role: 'viewer' }, adminToken);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.invitationTokenHash = sha256(rawToken);
    user!.invitationExpiresAt = new Date(Date.now() + 3600_000);
    await user!.save();
    const first = await post('/api/v1/auth/accept-invitation', { token: rawToken, password: 'ChosenPassw0rd!' });
    expect(first.status).toBe(200);
    const second = await post('/api/v1/auth/accept-invitation', { token: rawToken, password: 'OtherPassw0rd!' });
    expect(second.status).toBe(400);
  });

  it('rejects expired invitations', async () => {
    const { adminToken } = await setupFirm('inv-exp');
    const email = `exp-${crypto.randomUUID()}@example.com`;
    await post('/api/v1/users/invite', { name: 'Exp Tester', email, role: 'viewer' }, adminToken);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.invitationTokenHash = sha256(rawToken);
    user!.invitationExpiresAt = new Date(Date.now() - 1000);
    await user!.save();
    const res = await post('/api/v1/auth/accept-invitation', { token: rawToken, password: 'ChosenPassw0rd!' });
    expect(res.status).toBe(400);
  });

  it('keeps the invited account scoped to the INVITING firm only', async () => {
    const { adminToken, companyId } = await setupFirm('inv-scope');
    const email = `scope-${crypto.randomUUID()}@example.com`;
    await post('/api/v1/users/invite', { name: 'Scope Tester', email, role: 'accountant' }, adminToken);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const user = await UserModel.findOne({ email });
    user!.invitationTokenHash = sha256(rawToken);
    user!.invitationExpiresAt = new Date(Date.now() + 3600_000);
    await user!.save();
    const accept = await post('/api/v1/auth/accept-invitation', { token: rawToken, password: 'ChosenPassw0rd!' });
    expect(accept.status).toBe(200);
    expect(accept.body.user.companyId).toBe(companyId);
  });
});
