import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDatabase } from './setup.js';
import { createApp } from '../src/app.js';
import { UserModel } from '../src/models/user.model.js';
import { bootstrapCompany } from './helpers.js';

const PW = 'Passw0rd!123';

describe('Self sign-up: precise, non-misleading errors', () => {
  beforeAll(async () => {
    await resetDatabase();
  });

  it('answers 409 NO_FIRM_CONFIGURED (not a route-style 404) when no firm exists yet', async () => {
    const app = createApp();
    const client = await request(app).post('/api/v1/clients/register').send({
      name: 'First Customer', email: 'nofirm-c@example.test', password: PW, businessName: 'Acme',
    });
    expect(client.status).toBe(409);
    expect(client.body.error.code).toBe('NO_FIRM_CONFIGURED');

    const staff = await request(app).post('/api/v1/auth/request-access').send({
      name: 'First Staff', email: 'nofirm-s@example.test', password: PW, requestedRole: 'manager',
    });
    expect(staff.status).toBe(409);
    expect(staff.body.error.code).toBe('NO_FIRM_CONFIGURED');
    expect(await UserModel.countDocuments({ email: /^nofirm-/ })).toBe(0);
  });

  it('lists failing fields for validation errors (request-access)', async () => {
    const app = createApp();
    const res = await request(app).post('/api/v1/auth/request-access').send({
      name: 'X', email: 'bad', password: 'short', requestedRole: 'employee',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password', 'requestedRole']));
  });

  it('staff access request stays inactive; login says PENDING only after the right password, then works once approved', async () => {
    const firm = await bootstrapCompany('signup-pending');
    const req1 = await request(firm.app).post('/api/v1/auth/request-access').send({
      name: 'Pending Manager', email: 'pending-mgr@example.test', password: PW, requestedRole: 'manager',
    });
    expect(req1.status).toBe(202);

    const wrongPw = await request(firm.app).post('/api/v1/auth/login').send({ email: 'pending-mgr@example.test', password: 'Wrong-pass-1' });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.error.code).toBe('UNAUTHORIZED');

    const pending = await request(firm.app).post('/api/v1/auth/login').send({ email: 'pending-mgr@example.test', password: PW });
    expect(pending.status).toBe(403);
    expect(pending.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');

    const user = await UserModel.findOne({ email: 'pending-mgr@example.test' });
    const approve = await request(firm.app)
      .patch(`/api/v1/users/${user!._id}`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ isActive: true });
    expect(approve.status).toBe(200);

    const ok = await request(firm.app).post('/api/v1/auth/login').send({ email: 'pending-mgr@example.test', password: PW });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
  });

  it('admin-deactivated accounts keep the generic 401 (no state leak)', async () => {
    const firm = await bootstrapCompany('signup-deact');
    await request(firm.app).patch(`/api/v1/users/${firm.manager.id}`).set('Authorization', `Bearer ${firm.adminToken}`).send({ isActive: false });
    const res = await request(firm.app).post('/api/v1/auth/login').send({ email: firm.manager.email, password: PW });
    expect(res.status).toBe(401);
  });
});
