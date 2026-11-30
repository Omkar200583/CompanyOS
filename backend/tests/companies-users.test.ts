import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany } from './helpers.js';

beforeAll(async () => {
  await resetDatabase();
});

describe('companies', () => {
  it('creates a company and links the creator as admin', async () => {
    const { app, adminToken, companyId } = await bootstrapCompany('co-create');
    const current = await request(app).get('/api/v1/companies/current').set('Authorization', `Bearer ${adminToken}`);
    expect(current.status).toBe(200);
    expect(current.body.company._id).toBe(companyId);
    expect(current.body.company.settings.approvalThresholdRupees).toBe(50000);
  });

  it('rejects a second company for the same user (400)', async () => {
    const { app, adminToken } = await bootstrapCompany('co-twice');
    const response = await request(app).post('/api/v1/companies').set('Authorization', `Bearer ${adminToken}`).send({
      name: 'Second Ltd',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('PATCH /companies/current updates settings (admin only)', async () => {
    const { app, adminToken, managerToken } = await bootstrapCompany('co-patch');
    const asManager = await request(app)
      .patch('/api/v1/companies/current')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ settings: { approvalThresholdRupees: 1000 } });
    expect(asManager.status).toBe(403);

    const asAdmin = await request(app)
      .patch('/api/v1/companies/current')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ settings: { approvalThresholdRupees: 25000 }, address: 'Mumbai, Maharashtra' });
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.company.settings.approvalThresholdRupees).toBe(25000);
    expect(asAdmin.body.company.address).toBe('Mumbai, Maharashtra');
  });

  it('blocks company-scoped routes for users without a company (403)', async () => {
    const { app } = await bootstrapCompany('co-none');
    const register = await request(app).post('/api/v1/auth/register').send({
      name: 'Companyless',
      email: 'co-none-companyless@example.com',
      password: 'Passw0rd!123',
    });
    const response = await request(app).get('/api/v1/companies/current').set('Authorization', `Bearer ${register.body.token}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

describe('users (admin-only management)', () => {
  it('lists users of the current company', async () => {
    const { app, adminToken } = await bootstrapCompany('users-list');
    const response = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.users.length).toBe(2);
    const roles = response.body.users.map((u: { role: string }) => u.role).sort();
    expect(roles).toEqual(['admin', 'manager']);
  });

  it('creates an accountant and uses their role for access checks', async () => {
    const { app, adminToken } = await bootstrapCompany('users-role');
    const created = await request(app).post('/api/v1/users').set('Authorization', `Bearer ${adminToken}`).send({
      name: 'Bean Counter',
      email: 'users-role-accountant@example.com',
      password: 'Passw0rd!123',
      role: 'accountant',
    });
    expect(created.status).toBe(201);
    expect(created.body.user.role).toBe('accountant');

    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'users-role-accountant@example.com',
      password: 'Passw0rd!123',
    });
    const usersForbidden = await request(app)
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(usersForbidden.status).toBe(403);
  });

  it('updates roles and deactivates users; deactivated logins fail', async () => {
    const { app, adminToken, managerToken, manager } = await bootstrapCompany('users-update');
    const patched = await request(app)
      .patch(`/api/v1/users/${manager.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'accountant', isActive: false });
    expect(patched.status).toBe(200);
    expect(patched.body.user.role).toBe('accountant');
    expect(patched.body.user.isActive).toBe(false);

    const login = await request(app).post('/api/v1/auth/login').send({
      email: manager.email,
      password: 'Passw0rd!123',
    });
    expect(login.status).toBe(401);

    const staleToken = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${managerToken}`);
    expect(staleToken.status).toBe(401);
  });

  it('scopes user listing to the tenant (no cross-company leaks)', async () => {
    const a = await bootstrapCompany('users-tenant-a');
    const b = await bootstrapCompany('users-tenant-b');
    const response = await request(a.app).get('/api/v1/users').set('Authorization', `Bearer ${b.adminToken}`);
    // b's admin token only sees b's users, never company A's.
    expect(response.status).toBe(200);
    expect(response.body.users.every((u: { email: string }) => u.email.includes('users-tenant-b'))).toBe(true);
  });
});
