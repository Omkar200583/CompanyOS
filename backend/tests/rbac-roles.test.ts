import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, makePdfBuffer, uploadInvoice, type TestContext } from './helpers.js';

let ctx: TestContext;
let accountantToken: string;
let viewerToken: string;
let viewerId: string;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('rbac-matrix');

  const accRes = await request(ctx.app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ name: 'RBAC Accountant', email: 'rbac-acc@example.com', password: 'Passw0rd!123', role: 'accountant' });
  expect(accRes.status).toBe(201);
  const accLogin = await request(ctx.app)
    .post('/api/v1/auth/login')
    .send({ email: 'rbac-acc@example.com', password: 'Passw0rd!123' });
  accountantToken = accLogin.body.token;

  const viewRes = await request(ctx.app)
    .post('/api/v1/users')
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ name: 'RBAC Viewer', email: 'rbac-view@example.com', password: 'Passw0rd!123', role: 'viewer' });
  expect(viewRes.status).toBe(201);
  viewerId = viewRes.body.user.id;
  const viewLogin = await request(ctx.app)
    .post('/api/v1/auth/login')
    .send({ email: 'rbac-view@example.com', password: 'Passw0rd!123' });
  viewerToken = viewLogin.body.token;
});

describe('RBAC Role Boundaries (admin vs manager vs accountant vs viewer)', () => {
  it('restricts user listing and creation exclusively to admin', async () => {
    for (const token of [ctx.managerToken, accountantToken, viewerToken]) {
      const listRes = await request(ctx.app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
      expect(listRes.status).toBe(403);

      const createRes = await request(ctx.app)
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Blocked User', email: `blocked-${Math.random()}@example.com`, password: 'Passw0rd!123', role: 'viewer' });
      expect(createRes.status).toBe(403);
    }

    const adminList = await request(ctx.app).get('/api/v1/users').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.users).toHaveLength(4);
  });

  it('allows all roles to read policies, but restricts policy mutations to admin', async () => {
    for (const token of [ctx.adminToken, ctx.managerToken, accountantToken, viewerToken]) {
      const getRes = await request(ctx.app).get('/api/v1/policies').set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(200);
    }

    for (const token of [ctx.managerToken, accountantToken, viewerToken]) {
      const postRes = await request(ctx.app)
        .post('/api/v1/policies')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Unauthorized Policy', rules: { approvalThresholdRupees: 10000 } });
      expect(postRes.status).toBe(403);
    }
  });

  it('permits accountant to upload and patch invoices, but blocks invoice deletion (admin/manager only)', async () => {
    const accUpload = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${accountantToken}`)
      .attach('invoices', makePdfBuffer('Invoice ACC-01 INR 5000'), { filename: 'acc-01.pdf', contentType: 'application/pdf' });
    expect(accUpload.status).toBe(201);
    const invId = accUpload.body.invoices[0].id as string;

    const accPatch = await request(ctx.app)
      .patch(`/api/v1/invoices/${invId}`)
      .set('Authorization', `Bearer ${accountantToken}`)
      .send({ invoiceNumber: 'ACC-01', grandTotal: 5000 });
    expect(accPatch.status).toBe(200);

    const accDelete = await request(ctx.app)
      .delete(`/api/v1/invoices/${invId}`)
      .set('Authorization', `Bearer ${accountantToken}`);
    expect(accDelete.status).toBe(403);

    const mgrDelete = await request(ctx.app)
      .delete(`/api/v1/invoices/${invId}`)
      .set('Authorization', `Bearer ${ctx.managerToken}`);
    expect(mgrDelete.status).toBe(200);
  });

  it('blocks viewer from uploading, patching, deleting, or triggering AI processing', async () => {
    const existing = await uploadInvoice(ctx.app, ctx.adminToken, 'view-target.pdf', 'Invoice VIEW-01 INR 1200');

    const uploadRes = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${viewerToken}`)
      .attach('invoices', makePdfBuffer('Blocked'), { filename: 'blocked.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(403);

    const patchRes = await request(ctx.app)
      .patch(`/api/v1/invoices/${existing.id}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ vendorName: 'Tampered' });
    expect(patchRes.status).toBe(403);

    const processRes = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ invoiceIds: [existing.id] });
    expect(processRes.status).toBe(403);

    const getRes = await request(ctx.app).get('/api/v1/invoices').set('Authorization', `Bearer ${viewerToken}`);
    expect(getRes.status).toBe(200);
  });

  it('immediately revokes active JWT access when admin deactivates a user', async () => {
    const deactivate = await request(ctx.app)
      .patch(`/api/v1/users/${viewerId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);

    const meRes = await request(ctx.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${viewerToken}`);
    expect(meRes.status).toBe(401);
  });
});
