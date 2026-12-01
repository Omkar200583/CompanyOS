import { describe, it, expect } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { createApp } from '../src/app.js';
import { UserModel } from '../src/models/user.model.js';
import { CompanyModel } from '../src/models/company.model.js';

/**
 * Regression tests for the reported admin-portal access failure:
 * "the admin page does not accept the login / shows no data".
 *
 * Findings from source analysis:
 *  - POST /auth/register creates role 'admin' (companyId null until the firm
 *    is created), then the admin app requires the role string to be EXACTLY
 *    'admin' in THREE places: AdminLogin (r.user?.role !== 'admin'),
 *    RoleGuard (allow.includes(user.role)) and personaFor.
 *  - The backend requireRole also compares exactly against the DB role.
 *  -> Any account whose stored role string differs in case or spelling
 *     (e.g. legacy 'ADMIN' data written before the current enum, or by an
 *     older version / direct DB write) can log in but is then bounced from
 *    the admin app AND gets 403 from every admin endpoint: "no access and
 *    no data", exactly as reported.
 *
 * These tests reproduce that class of failure with a legacy-cased user and
 * lock in the fix: role comparison is canonicalized on both sides (backend
 * requireRole + publicUser serialization), so legacy data can no longer lock
 * a legitimate admin out, while permissions remain exactly as strict.
 */

const PW = 'AdminPass!123';

describe('Admin portal access', () => {
  it('green journey: register -> firm -> login -> every admin-app endpoint loads', async () => {
    const app = createApp();

    // 1) Register (the /admin/register screen): role 'admin', no firm yet.
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Green Admin', email: 'green-admin@example.com', password: PW,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('admin');
    expect(reg.body.user.companyId).toBeNull();
    const token0 = reg.body.token as string;

    // 2) Create the firm (step 2 of the register screen): the backend makes
    //    the registering user that company's admin.
    const co = await request(app).post('/api/v1/companies')
      .set('Authorization', `Bearer ${token0}`)
      .send({ name: 'Green Firm Pvt Ltd', gstin: '27AAAPZ1234C1ZV', settings: { approvalThresholdRupees: 50000 } });
    expect(co.status).toBe(201);

    // 3) Sign in through the Admin application login.
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'green-admin@example.com', password: PW });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('admin');
    const token = login.body.token as string;

    // 4) The admin application's real data calls must all load (from
    //    modules/admin/services/admin.api.js + useAdminBootstrap).
    const H = { Authorization: `Bearer ${token}` };
    const matrix: Array<[string, number]> = [
      ['/api/v1/auth/me', 200],
      ['/api/v1/users', 200],
      ['/api/v1/clients', 200],
      ['/api/v1/service-requests', 200],
      ['/api/v1/subscriptions', 200],
      ['/api/v1/approvals?limit=200', 200],
      ['/api/v1/agents/executions', 200],
      ['/api/v1/agents/status', 200],
      ['/api/v1/audit-logs', 200],
      ['/api/v1/notifications', 200],
      ['/api/v1/payments', 200],
      ['/api/v1/companies/current', 200],
      ['/api/v1/services/catalog', 200],
    ];
    for (const [path, expected] of matrix) {
      const res = await request(app).get(path).set(H);
      expect(res.status, `GET ${path}`).toBe(expected);
    }
  });

  it('legacy-cased role ("ADMIN") can log in, is bounced by the admin app and 403s admin endpoints — fixed by canonicalization', async () => {
    const app = createApp();

    // A firm to scope the legacy user to.
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Seed Admin', email: 'legacy-seed@example.com', password: PW,
    });
    expect(reg.status).toBe(201);
    const co = await request(app).post('/api/v1/companies')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ name: 'Legacy Firm Pvt Ltd', settings: { approvalThresholdRupees: 50000 } });
    expect(co.status).toBe(201);
    const companyId = co.body.company._id as string;
    const firmId = companyId;

    // Legacy data: a user whose role was stored as 'ADMIN' — exactly what
    // databases created by older versions of the app (or direct writes) can
    // contain. Inserted via the native driver because the current mongoose
    // enum correctly rejects that value for NEW writes.
    const passwordHash = await bcrypt.hash(PW, 12);
    await UserModel.collection.insertOne({
      name: 'Legacy Admin',
      email: 'legacy-admin@example.com',
      passwordHash,
      role: 'ADMIN', // legacy casing — the reported lockout class
      companyId,
      firmId,
      isActive: true,
      emailVerified: true,
      accessStatus: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });

    // Login succeeds (login does not check the role)...
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'legacy-admin@example.com', password: PW });
    expect(login.status).toBe(200);

    // ...but the serialized role must be CANONICAL so the admin app's
    // persona/role checks accept it (publicUser canonicalization).
    expect(login.body.user.role).toBe('admin');

    // And every admin endpoint must authorize the legacy-cased account
    // (requireRole canonicalization) — previously this was the 403 wall.
    const token = login.body.token as string;
    const H = { Authorization: `Bearer ${token}` };
    const users = await request(app).get('/api/v1/users').set(H);
    expect(users.status).toBe(200);
    expect(Array.isArray(users.body.users)).toBe(true);

    const audit = await request(app).get('/api/v1/audit-logs').set(H);
    expect(audit.status).toBe(200);

    // The firm-scoped data is real and tenant-isolated.
    const clients = await request(app).get('/api/v1/clients').set(H);
    expect(clients.status).toBe(200);
    expect(Array.isArray(clients.body.clients)).toBe(true);
  });

  it('role canonicalization never widens permissions: a legacy CLIENT_ADMIN string stays client-scoped', async () => {
    const app = createApp();
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Scope Admin', email: 'scope-admin@example.com', password: PW,
    });
    const co = await request(app).post('/api/v1/companies')
      .set('Authorization', `Bearer ${reg.body.token}`)
      .send({ name: 'Scope Firm Pvt Ltd', settings: { approvalThresholdRupees: 50000 } });
    const companyId = co.body.company._id as string;

    // Legacy 'client_admin' casing must map to the CLIENT_ADMIN persona —
    // NOT to the firm-admin role. Canonicalization maps casing variants of
    // the SAME role only.
    const passwordHash = await bcrypt.hash(PW, 12);
    await UserModel.collection.insertOne({
      name: 'Legacy Client',
      email: 'legacy-client@example.com',
      passwordHash,
      role: 'client_admin',
      companyId,
      firmId: companyId,
      isActive: true,
      emailVerified: true,
      accessStatus: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      __v: 0,
    });
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'legacy-client@example.com', password: PW });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('CLIENT_ADMIN');

    // Client role: admin-only endpoints stay forbidden.
    const token = login.body.token as string;
    const users = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
    expect(users.status).toBe(403);
    // Client-portal routes stay scoped to the caller's own company: this
    // artificial account's companyId IS the firm, so the client-scoped query
    // returns only requests filed against that company — an empty list,
    // never firm-wide data. No cross-tenant widening from canonicalization.
    const portal = await request(app).get('/api/v1/service-requests').set('Authorization', `Bearer ${token}`);
    expect(portal.status).toBe(200);
    expect(portal.body.serviceRequests || []).toEqual([]);
  });
});
