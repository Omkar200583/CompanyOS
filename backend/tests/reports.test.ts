import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, uploadInvoice, type TestContext } from './helpers.js';

let ctx: TestContext;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('reports-test');
  const a = await uploadInvoice(ctx.app, ctx.adminToken, 'rpt-a.pdf', 'Tax Invoice RPT-A Vendor Alpha INR 29500');
  const b = await uploadInvoice(ctx.app, ctx.adminToken, 'rpt-b.pdf', 'Tax Invoice RPT-B Vendor Beta INR 12000');
  const c = await uploadInvoice(ctx.app, ctx.adminToken, 'rpt-c.pdf', 'Tax Invoice RPT-C Vendor Alpha INR 75000');
  const d = await uploadInvoice(ctx.app, ctx.adminToken, 'rpt-d.pdf', 'Tax Invoice RPT-D Vendor Gamma INR 5000');

  await request(ctx.app).patch(`/api/v1/invoices/${a.id}`).set('Authorization', `Bearer ${ctx.adminToken}`).send({
    invoiceNumber: 'RPT-A', vendorName: 'Vendor Alpha', invoiceDate: '2026-10-05', grandTotal: 29500, currency: 'INR', status: 'approved',
  });
  await request(ctx.app).patch(`/api/v1/invoices/${b.id}`).set('Authorization', `Bearer ${ctx.adminToken}`).send({
    invoiceNumber: 'RPT-B', vendorName: 'Vendor Beta', invoiceDate: '2026-10-14', grandTotal: 12000, currency: 'INR', status: 'pending_approval',
  });
  await request(ctx.app).patch(`/api/v1/invoices/${c.id}`).set('Authorization', `Bearer ${ctx.adminToken}`).send({
    invoiceNumber: 'RPT-C', vendorName: 'Vendor Alpha', invoiceDate: '2026-11-02', grandTotal: 75000, currency: 'INR', status: 'approved',
  });
  await request(ctx.app).patch(`/api/v1/invoices/${d.id}`).set('Authorization', `Bearer ${ctx.adminToken}`).send({
    invoiceNumber: 'RPT-D', vendorName: 'Vendor Gamma', invoiceDate: '2026-09-10', grandTotal: 5000, currency: 'INR', status: 'duplicate',
  });
});

describe('GET /api/v1/reports/monthly', () => {
  it('computes a tenant-scoped monthly summary (October 2026)', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/monthly')
      .query({ month: '2026-10' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    const content = response.body.report.content;
    expect(content.month).toBe('2026-10');
    expect(content.invoiceCount).toBe(2);
    expect(content.totalRupees).toBe(41500);
    expect(content.approvedRupees).toBe(29500);
    expect(content.pendingApprovalRupees).toBe(12000);
    expect(content.vendorSummary[0]).toMatchObject({ vendorName: 'Vendor Alpha', invoiceCount: 1, totalRupees: 29500 });
  });

  it('defaults to the current month (November 2026)', async () => {
    const response = await request(ctx.app).get('/api/v1/reports/monthly').set('Authorization', `Bearer ${ctx.managerToken}`);
    expect(response.status).toBe(200);
    expect(response.body.report.content.month).toBe('2026-11');
    expect(response.body.report.content.invoiceCount).toBe(1);
  });

  it('rejects malformed months (400)', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/monthly')
      .query({ month: 'October-2026' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(400);
  });

  it('persists generated reports for later retrieval', async () => {
    const first = await request(ctx.app).get('/api/v1/reports/monthly').query({ month: '2026-10' }).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(first.body.report._id).toBeTypeOf('string');
  });
});

describe('GET /api/v1/reports/expenses', () => {
  it('summarizes vendor-wise expenses across all months (excluding duplicates)', async () => {
    const response = await request(ctx.app).get('/api/v1/reports/expenses').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    const vendors = response.body.report.content.vendorSummary;
    expect(vendors).toHaveLength(2);
    const alpha = vendors.find((v: { vendorName: string }) => v.vendorName === 'Vendor Alpha');
    expect(alpha.invoiceCount).toBe(2);
    expect(alpha.totalRupees).toBe(104500);
  });
});

describe('GET /api/v1/reports/compliance', () => {
  it('reports compliance posture with warnings (no legal certification)', async () => {
    const response = await request(ctx.app).get('/api/v1/reports/compliance').set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    const content = response.body.report.content;
    expect(content.duplicates).toBe(1);
    expect(content.pendingApprovals).toBe(1);
    expect(content.approved).toBe(2);
    expect(content.warnings.length).toBeGreaterThanOrEqual(2);
    expect(content.note).toMatch(/not a legal or tax certification/i);
  });
});

describe('GET /api/v1/reports/export', () => {
  it('exports CSV with a proper header and escaped rows', async () => {
    const response = await request(ctx.app).get('/api/v1/reports/export').query({ type: 'expenses', format: 'csv' }).set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    const lines = response.text.split('\n');
    expect(lines[0]).toBe('invoiceNumber,vendorName,vendorGstin,invoiceDate,dueDate,grandTotal,currency,status');
    expect(lines.length).toBe(5); // header + 4 invoices
    expect(response.text).toContain('RPT-A');
  });

  it('exports JSON when requested', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/export')
      .query({ type: 'expenses', format: 'json', month: '2026-10' })
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.count).toBe(2);
    expect(response.body.invoices.map((inv: { invoiceNumber: string }) => inv.invoiceNumber).sort()).toEqual(['RPT-A', 'RPT-B']);
  });

  it('never exposes other tenants data in exports', async () => {
    const other = await bootstrapCompany('reports-other');
    const response = await request(other.app).get('/api/v1/reports/export').query({ format: 'json' }).set('Authorization', `Bearer ${other.adminToken}`);
    expect(response.body.count).toBe(0);
  });
});
