import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, type TestContext } from './helpers.js';
import { FirmWorkItemModel } from '../src/modules/firm-ops/firm-work-item.model.js';
import { FirmPaymentEventModel } from '../src/modules/firm-ops/firm-payment-event.model.js';

let firm: TestContext;
let vendorA: { token: string; vendorId: string };
let vendorB: { token: string; vendorId: string };
let itemA: string;
let itemB: string;
let deptItem: string;

async function registerVendor(app: TestContext['app'], name: string, email: string, firmId: string) {
  const res = await request(app)
    .post('/api/v1/vendor/register')
    .send({ vendorName: name, email, password: 'Passw0rd!123', firm: firmId });
  if (res.status !== 201) throw new Error(`vendor register failed: ${JSON.stringify(res.body)}`);
  return { token: res.body.token as string, vendorId: res.body.user.vendorId as string };
}

beforeAll(async () => {
  await resetDatabase();
  firm = await bootstrapCompany('vend-iso');
  vendorA = await registerVendor(firm.app, 'Vendor A Ltd', 'vendor-a@example.com', firm.companyId);
  vendorB = await registerVendor(firm.app, 'Vendor B Ltd', 'vendor-b@example.com', firm.companyId);

  const a = await FirmWorkItemModel.create({ firmId: firm.companyId, vendorId: vendorA.vendorId, department: 'ACCOUNTING', title: 'A order' });
  const b = await FirmWorkItemModel.create({ firmId: firm.companyId, vendorId: vendorB.vendorId, department: 'ACCOUNTING', title: 'B order' });
  const d = await FirmWorkItemModel.create({ firmId: firm.companyId, department: 'VENDOR_MANAGEMENT', title: 'Unassigned dept item' });
  itemA = String(a._id);
  itemB = String(b._id);
  deptItem = String(d._id);

  await FirmPaymentEventModel.create({ firmId: firm.companyId, vendorId: vendorA.vendorId, eventKey: 'pay-a', eventType: 'payout', amountPaise: 1000 });
  await FirmPaymentEventModel.create({ firmId: firm.companyId, vendorId: vendorB.vendorId, eventKey: 'pay-b', eventType: 'payout', amountPaise: 2000 });
  await FirmPaymentEventModel.create({ firmId: firm.companyId, eventKey: 'pay-firm', eventType: 'client', amountPaise: 3000 });
});

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('Vendor portal isolation', () => {
  it('rejects non-vendor roles on private vendor routes', async () => {
    for (const path of ['/vendor/profile', '/vendor/assignments', '/vendor/deliverables', '/vendor/payments']) {
      const res = await request(firm.app).get(`/api/v1${path}`).set(auth(firm.managerToken));
      expect(res.status).toBe(403);
    }
  });

  it('lists only the vendor\'s own assignments (no department-wide items)', async () => {
    const res = await request(firm.app).get('/api/v1/vendor/assignments').set(auth(vendorA.token));
    expect(res.status).toBe(200);
    const ids = res.body.assignments.map((x: { _id: string }) => String(x._id));
    expect(ids).toEqual([itemA]);
  });

  it('blocks reading or submitting another vendor\'s work order', async () => {
    const get = await request(firm.app).get(`/api/v1/vendor/assignments/${itemB}`).set(auth(vendorA.token));
    expect(get.status).toBe(404);
    const dept = await request(firm.app).get(`/api/v1/vendor/assignments/${deptItem}`).set(auth(vendorA.token));
    expect(dept.status).toBe(404);
    const submit = await request(firm.app)
      .post(`/api/v1/vendor/assignments/${itemB}/deliverable`)
      .set(auth(vendorA.token))
      .send({ summary: 'hijack' });
    expect(submit.status).toBe(404);
    const own = await request(firm.app)
      .post(`/api/v1/vendor/assignments/${itemA}/deliverable`)
      .set(auth(vendorA.token))
      .send({ summary: 'done' });
    expect(own.status).toBe(201);
  });

  it('scopes payments to the vendor', async () => {
    const res = await request(firm.app).get('/api/v1/vendor/payments').set(auth(vendorA.token));
    expect(res.status).toBe(200);
    expect(res.body.payments.map((p: { eventKey: string }) => p.eventKey)).toEqual(['pay-a']);
  });

  it('returns no firm-wide deliverables for a vendor with no linked work', async () => {
    const res = await request(firm.app).get('/api/v1/vendor/deliverables').set(auth(vendorB.token));
    expect(res.status).toBe(200);
    expect(res.body.deliverables).toEqual([]);
  });

  it('prevents vendors from creating firm work items and scopes the overview', async () => {
    const create = await request(firm.app)
      .post('/api/v1/firm-ops/work-items')
      .set(auth(vendorA.token))
      .send({ department: 'ACCOUNTING', title: 'x' });
    expect(create.status).toBe(403);
    const overview = await request(firm.app).get('/api/v1/firm-ops/overview').set(auth(vendorA.token));
    expect(overview.status).toBe(200);
    expect(overview.body.items.map((i: { _id: string }) => String(i._id))).toEqual([itemA]);
  });
});
