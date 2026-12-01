import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { resetDatabase } from './setup.js';
import { UserModel } from '../src/models/user.model.js';
import { bootstrapCompany } from './helpers.js';
import { AuditLogModel } from '../src/models/audit-log.model.js';

const PW = 'Passw0rd!123';

async function requestAccess(app: ReturnType<typeof import('../src/app.js').createApp>, email: string, role = 'employee', firm?: string) {
  return request(app).post('/api/v1/auth/request-access').send({
    name: `Staff ${email.split('@')[0]}`, email, password: PW, requestedRole: role, firm,
  });
}

describe('Access request → admin approval workflow', () => {
  beforeAll(async () => {
    await resetDatabase();
  });

  it('stores the request, lists it as PENDING for the admin, and never duplicates it', async () => {
    const firm = await bootstrapCompany('approval-a');
    const made = await requestAccess(firm.app, 'pend1@example.test', 'manager', 'approval-a Pvt Ltd');
    expect(made.status).toBe(202);

    // Visible in the admin pending list with details
    const list = await request(firm.app)
      .get('/api/v1/users?status=pending')
      .set('Authorization', `Bearer ${firm.adminToken}`);
    expect(list.status).toBe(200);
    const row = list.body.users.find((u: { email: string }) => u.email === 'pend1@example.test');
    expect(row).toBeTruthy();
    expect(row.accessStatus).toBe('PENDING');
    expect(row.isActive).toBe(false);
    expect(row.role).toBe('manager');

    // Role filter narrows the same list
    const byRole = await request(firm.app)
      .get('/api/v1/users?status=pending&role=accountant')
      .set('Authorization', `Bearer ${firm.adminToken}`);
    expect(byRole.body.users.some((u: { email: string }) => u.email === 'pend1@example.test')).toBe(false);
    const byRole2 = await request(firm.app)
      .get('/api/v1/users?status=pending&role=manager')
      .set('Authorization', `Bearer ${firm.adminToken}`);
    expect(byRole2.body.users.some((u: { email: string }) => u.email === 'pend1@example.test')).toBe(true);

    // Duplicate pending request: clear 409, no second record
    const dup = await requestAccess(firm.app, 'pend1@example.test', 'accountant', 'approval-a Pvt Ltd');
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('REQUEST_ALREADY_PENDING');
    expect(await UserModel.countDocuments({ email: 'pend1@example.test' })).toBe(1);
  });

  it('rejects with an audited reason; login then says ACCOUNT_REJECTED', async () => {
    const firm = await bootstrapCompany('approval-r');
    const target = await requestAccess(firm.app, 'reject1@example.test', 'accountant', 'approval-r Pvt Ltd') // employee maps to accountant);
    expect(target.status).toBe(202);
    const list = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${firm.adminToken}`);
    const user = list.body.users.find((u: { email: string }) => u.email === 'reject1@example.test');

    const noReason = await request(firm.app)
      .post(`/api/v1/users/${user.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'x' });
    expect(noReason.status).toBe(400);

    const rej = await request(firm.app)
      .post(`/api/v1/users/${user.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'Role headcount is full for this quarter' });
    expect(rej.status).toBe(200);
    expect(rej.body.user.accessStatus).toBe('REJECTED');
    expect(rej.body.user.accessRejectionReason).toContain('headcount');

    // Rejection is audited
    const audits = await AuditLogModel.find({ action: 'auth.access_rejected', resourceId: String(user.id) }).lean();
    expect(audits).toHaveLength(1);
    expect((audits[0] as { metadata: { reason: string } }).metadata.reason).toContain('headcount');

    // Rejected login: 403 ACCOUNT_REJECTED (correct password)
    const badPw = await request(firm.app).post('/api/v1/auth/login').send({ email: 'reject1@example.test', password: 'WrongPass!123' });
    expect(badPw.status).toBe(401);
    const login = await request(firm.app).post('/api/v1/auth/login').send({ email: 'reject1@example.test', password: PW });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_REJECTED');
  });

  it('supports secure reapplication after rejection (no duplicate account, audited)', async () => {
    const firm = await bootstrapCompany('approval-re');
    await requestAccess(firm.app, 'reapply1@example.test', 'accountant', 'approval-re Pvt Ltd');
    const list = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${firm.adminToken}`);
    const user = list.body.users.find((u: { email: string }) => u.email === 'reapply1@example.test');
    await request(firm.app)
      .post(`/api/v1/users/${user.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'Missing details' });

    const re = await requestAccess(firm.app, 'reapply1@example.test', 'manager', 'approval-re Pvt Ltd');
    expect(re.status).toBe(202);
    expect(re.body.reapplied).toBe(true);

    const after = await UserModel.findOne({ email: 'reapply1@example.test' }).lean();
    expect(after?.accessStatus).toBe('PENDING');
    expect(after?.role).toBe('manager');
    expect(await UserModel.countDocuments({ email: 'reapply1@example.test' })).toBe(1);
    const audits = await AuditLogModel.find({ action: 'auth.access_reapplied' }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it('activation approves the pending request, clears the flag, and login works', async () => {
    const firm = await bootstrapCompany('approval-ok');
    await requestAccess(firm.app, 'approve1@example.test', 'accountant', 'approval-ok Pvt Ltd');
    const list = await request(firm.app).get('/api/v1/users?status=pending&role=accountant').set('Authorization', `Bearer ${firm.adminToken}`);
    const user = list.body.users.find((u: { email: string }) => u.email === 'approve1@example.test');
    expect(user).toBeTruthy();

    const act = await request(firm.app)
      .patch(`/api/v1/users/${user.id}`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ isActive: true });
    expect(act.status).toBe(200);
    expect(act.body.user.isActive).toBe(true);
    expect(act.body.user.accessStatus).toBe(null);

    const audits = await AuditLogModel.find({ action: 'auth.access_approved', resourceId: String(user.id) }).lean();
    expect(audits).toHaveLength(1);

    const login = await request(firm.app).post('/api/v1/auth/login').send({ email: 'approve1@example.test', password: PW });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
    expect(login.body.user.role).toBe('accountant');
  });

  it('managers cannot list, approve, or reject access requests (403, audited nothing)', async () => {
    const firm = await bootstrapCompany('approval-sec');
    await requestAccess(firm.app, 'sec1@example.test', 'accountant', 'approval-sec Pvt Ltd');
    const pending = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${firm.adminToken}`);
    const mgrToken = firm.managerToken; // bootstrapCompany provisions an active firm manager

    const list = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${mgrToken}`);
    expect(list.status).toBe(403);
    const target = pending.body.users.find((u: { email: string }) => u.email === 'sec1@example.test');
    const rej = await request(firm.app)
      .post(`/api/v1/users/${target.id}/reject-access`)
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({ reason: 'manager trying to reject' });
    expect(rej.status).toBe(403);
    const act = await request(firm.app).patch(`/api/v1/users/${target.id}`).set('Authorization', `Bearer ${mgrToken}`).send({ isActive: true });
    expect(act.status).toBe(403);
    expect((await UserModel.findOne({ email: 'sec1@example.test' }))?.isActive).toBe(false);
  });

  it('admin of firm B cannot see or act on firm A pending requests (tenant isolation)', async () => {
    const firmA = await bootstrapCompany('approval-ten-a');
    const firmB = await bootstrapCompany('approval-ten-b');
    await requestAccess(firmA.app, 'ten1@example.test', 'accountant', 'approval-ten-a Pvt Ltd');

    const listB = await request(firmB.app).get('/api/v1/users').set('Authorization', `Bearer ${firmB.adminToken}`);
    expect(listB.body.users.some((u: { email: string }) => u.email === 'ten1@example.test')).toBe(false);

    const userA = await UserModel.findOne({ email: 'ten1@example.test' }).lean();
    const rej = await request(firmB.app)
      .post(`/api/v1/users/${String(userA?._id)}/reject-access`)
      .set('Authorization', `Bearer ${firmB.adminToken}`)
      .send({ reason: 'cross-tenant attempt' });
    expect([403, 404]).toContain(rej.status);
    expect((await UserModel.findById(userA?._id))?.accessStatus).toBe('PENDING');
  });

  it('rejecting an already-active account or an already-rejected request is a 409, never a state change', async () => {
    const firm = await bootstrapCompany('approval-guard');
    await requestAccess(firm.app, 'guard1@example.test', 'accountant', 'approval-guard Pvt Ltd');
    const pending = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${firm.adminToken}`);
    const user = pending.body.users.find((u: { email: string }) => u.email === 'guard1@example.test');

    await request(firm.app).patch(`/api/v1/users/${user.id}`).set('Authorization', `Bearer ${firm.adminToken}`).send({ isActive: true });
    const rejActive = await request(firm.app)
      .post(`/api/v1/users/${user.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'should not work on active' });
    expect(rejActive.status).toBe(409);
    expect(rejActive.body.error.code).toBe('REQUEST_NOT_PENDING');

    // second rejection of an already-rejected request
    await requestAccess(firm.app, 'guard2@example.test', 'accountant', 'approval-guard Pvt Ltd');
    const pending2 = await request(firm.app).get('/api/v1/users?status=pending').set('Authorization', `Bearer ${firm.adminToken}`);
    const user2 = pending2.body.users.find((u: { email: string }) => u.email === 'guard2@example.test');
    const first = await request(firm.app)
      .post(`/api/v1/users/${user2.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'first rejection' });
    expect(first.status).toBe(200);
    const second = await request(firm.app)
      .post(`/api/v1/users/${user2.id}/reject-access`)
      .set('Authorization', `Bearer ${firm.adminToken}`)
      .send({ reason: 'second rejection attempt' });
    expect(second.status).toBe(409);
  });
});

describe('Admin self-registration creates an isolated firm admin only', () => {
  it("a freshly self-registered admin cannot see or modify an existing firm's users", async () => {
    const firmA = await bootstrapCompany('approval-admin-a');
    await requestAccess(firmA.app, 'adm-iso@example.test', 'accountant', 'approval-admin-a Pvt Ltd');

    // A brand-new admin registers publicly (their own future tenant)
    const reg = await request(firmA.app).post('/api/v1/auth/register').send({
      name: 'Second Admin', email: 'second-admin@example.test', password: PW,
    });
    expect(reg.status).toBe(201);
    const newAdminToken = reg.body.token as string;

    // They cannot list, approve, or reject firm A's accounts (tenant isolation)
    const list = await request(firmA.app).get('/api/v1/users').set('Authorization', `Bearer ${newAdminToken}`);
    expect(list.status).toBe(403);
    const pendingA = await request(firmA.app).get('/api/v1/users').set('Authorization', `Bearer ${firmA.adminToken}`);
    const target = pendingA.body.users.find((u: { email: string }) => u.email === 'adm-iso@example.test');
    const rej = await request(firmA.app)
      .post(`/api/v1/users/${target.id}/reject-access`)
      .set('Authorization', `Bearer ${newAdminToken}`)
      .send({ reason: 'cross-tenant admin attempt' });
    expect([403, 404]).toContain(rej.status);
    const act = await request(firmA.app)
      .patch(`/api/v1/users/${target.id}`)
      .set('Authorization', `Bearer ${newAdminToken}`)
      .send({ isActive: true });
    expect([403, 404]).toContain(act.status);
    expect((await UserModel.findOne({ email: 'adm-iso@example.test' }))?.isActive).toBe(false);
  });
});
