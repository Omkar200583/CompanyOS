import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, makePdfBuffer, makePngBuffer, type TestContext } from './helpers.js';
import { mockEngineState, setExecution } from './mock-ai-engine.js';

let ctx: TestContext;
let other: TestContext;
let uploadedId: string;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('inv-main');
  other = await bootstrapCompany('inv-other');
  const invoice = await uploadInvoice(ctx.app, ctx.adminToken, 'invoice-a.pdf', 'Tax Invoice INV-A-001 Vendor One Total INR 29500');
  uploadedId = invoice.id;
});

describe('POST /api/v1/invoices/upload', () => {
  it('stores PDFs with checksums and an uploaded status', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .attach('invoices', makePdfBuffer('Tax Invoice INV-B-002 Vendor Two INR 12000'), {
        filename: 'invoice-b.pdf',
        contentType: 'application/pdf',
      });
    expect(response.status).toBe(201);
    expect(response.body.count).toBe(1);
    const invoice = response.body.invoices[0];
    expect(invoice.status).toBe('uploaded');
    expect(invoice.file.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(invoice.file.mimeType).toBe('application/pdf');
  });

  it('accepts multiple files in one request', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .attach('invoices', makePdfBuffer('Tax Invoice INV-C-003 Vendor Three INR 75000'), { filename: 'invoice-c.pdf', contentType: 'application/pdf' })
      .attach('invoices', makePdfBuffer('Tax Invoice INV-D-004 Vendor Four INR 5000'), { filename: 'invoice-d.pdf', contentType: 'application/pdf' });
    expect(response.status).toBe(201);
    expect(response.body.count).toBe(2);
  });

  it('rejects unsupported file types (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .attach('invoices', Buffer.from('not really an exe'), { filename: 'invoice.exe', contentType: 'application/x-msdownload' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects empty uploads (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/No invoice files/i);
  });

  it('forbids viewers from uploading (403)', async () => {
    const viewer = await request(ctx.app).post('/api/v1/users').set('Authorization', `Bearer ${ctx.adminToken}`).send({
      name: 'Spectator',
      email: 'inv-main-viewer@example.com',
      password: 'Passw0rd!123',
      role: 'viewer',
    });
    const login = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'inv-main-viewer@example.com',
      password: 'Passw0rd!123',
    });
    expect(viewer.status).toBe(201);
    const response = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${login.body.token}`)
      .attach('invoices', makePngBuffer(), { filename: 'receipt.png', contentType: 'image/png' });
    expect(response.status).toBe(403);
  });
});

describe('GET /api/v1/invoices', () => {
  it('lists invoices of the tenant with pagination', async () => {
    const response = await request(ctx.app).get('/api/v1/invoices').query({ limit: 2, offset: 0 }).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.limit).toBe(2);
    expect(response.body.count).toBe(2);
    expect(response.body.total).toBeGreaterThanOrEqual(3);
  });

  it('filters by status', async () => {
    const response = await request(ctx.app).get('/api/v1/invoices').query({ status: 'uploaded' }).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.invoices.every((inv: { status: string }) => inv.status === 'uploaded')).toBe(true);
  });

  it('never leaks other tenants invoices', async () => {
    const response = await request(other.app).get('/api/v1/invoices').set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(0);
  });

  it('returns 404 for another tenant invoice id', async () => {
    const response = await request(other.app).get(`/api/v1/invoices/${uploadedId}`).set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.status).toBe(404);
  });
});

describe('PATCH/DELETE /api/v1/invoices/:id', () => {
  it('patches editable fields and audits the change', async () => {
    const response = await request(ctx.app)
      .patch(`/api/v1/invoices/${uploadedId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ vendorName: 'Vendor One Corrected', grandTotal: 29500.5 });
    expect(response.status).toBe(200);
    expect(response.body.invoice.vendorName).toBe('Vendor One Corrected');
    expect(response.body.invoice.grandTotal).toBe(29500.5);

    const audit = await request(ctx.app)
      .get('/api/v1/audit-logs')
      .query({ action: 'invoice.updated' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(audit.body.total).toBe(1);
  });

  it('validates the patch body (400 for bad values)', async () => {
    const response = await request(ctx.app)
      .patch(`/api/v1/invoices/${uploadedId}`)
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ grandTotal: 'lots-of-money' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('forbids accountants from deleting (403)', async () => {
    const accountant = await request(ctx.app).post('/api/v1/users').set('Authorization', `Bearer ${ctx.adminToken}`).send({
      name: 'Keeper',
      email: 'inv-main-accountant@example.com',
      password: 'Passw0rd!123',
      role: 'accountant',
    });
    const login = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'inv-main-accountant@example.com',
      password: 'Passw0rd!123',
    });
    expect(accountant.status).toBe(201);
    const response = await request(ctx.app)
      .delete(`/api/v1/invoices/${uploadedId}`)
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(response.status).toBe(403);
  });

  it('deletes an invoice and its stored file (admin)', async () => {
    const create = await uploadInvoice(ctx.app, ctx.adminToken, 'invoice-del.pdf', 'Tax Invoice INV-DEL-9 Temporary');
    const response = await request(ctx.app).delete(`/api/v1/invoices/${create.id}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.deleted).toBe(true);
    const gone = await request(ctx.app).get(`/api/v1/invoices/${create.id}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(gone.status).toBe(404);
  });
});

describe('POST /api/v1/invoices/process (job-based AI workflow)', () => {
  it('starts processing via the AI Engine and records an execution', async () => {
    const list = await request(ctx.app).get('/api/v1/invoices').set('Authorization', `Bearer ${ctx.adminToken}`);
    const ids = list.body.invoices.slice(0, 2).map((inv: { id: string }) => inv.id);
    expect(ids.length).toBe(2);

    const response = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: ids });
    expect(response.status).toBe(202);
    expect(response.body.executionId).toBeTypeOf('string');
    expect(mockEngineState.executions.size).toBeGreaterThan(0);

    const executionId = response.body.executionId as string;
    const engineInvoiceIds = (mockEngineState.executions.get(executionId) as { invoiceIds: string[] }).invoiceIds;
    const detail = await request(ctx.app).get(`/api/v1/agents/executions/${executionId}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.execution.executionId).toBe(executionId);
    expect(detail.body.execution.status).toBe('queued');

    // Simulate the engine finishing the workflow.
    setExecution(executionId, {
      status: 'completed',
      result: {
        report: {
          data: {
            invoices: engineInvoiceIds.map((engineInvoiceId, index) => ({
              invoiceId: engineInvoiceId,
              status: 'valid',
              invoiceNumber: `INV-SYNC-${index}`,
              vendorName: `Synced Vendor ${index}`,
              grandTotal: 1000 + index,
              currency: 'INR',
            })),
          },
        },
        approvals: [],
      },
    });

    const synced = await request(ctx.app).get(`/api/v1/agents/executions/${executionId}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(synced.body.execution.status).toBe('completed');

    const refreshed = await request(ctx.app).get(`/api/v1/invoices/${ids[0]}`).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(refreshed.body.invoice.status).toBe('verified');
    expect(refreshed.body.invoice.invoiceNumber).toMatch(/^INV-SYNC-\d+$/);
    expect(refreshed.body.invoice.vendorName).toMatch(/^Synced Vendor \d+$/);
    expect(engineInvoiceIds[0]).toBeTypeOf('string');
  });

  it('prevents duplicate workflow execution while invoices are in flight (409)', async () => {
    const fresh = await uploadInvoice(ctx.app, ctx.adminToken, 'invoice-dupe-guard.pdf', 'Tax Invoice DUPEGUARD-1 In Flight');
    const start = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [fresh.id] });
    expect(start.status).toBe(202);

    const again = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [fresh.id] });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('CONFLICT');
    expect(again.body.error.message).toMatch(/already being processed/i);
  });

  it('rejects process requests for invoices outside the tenant (404)', async () => {
    const foreign = await uploadInvoice(other.app, other.adminToken, 'invoice-other.pdf', 'Tax Invoice INV-OTHER-1 Other Tenant');
    const response = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [foreign.id] });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('validates the invoiceIds payload (400)', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/invoices/process')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({ invoiceIds: [] });
    expect(response.status).toBe(400);
  });
});
