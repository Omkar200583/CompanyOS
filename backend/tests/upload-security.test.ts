import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { resetDatabase } from './setup.js';
import { bootstrapCompany, makePdfBuffer, makePngBuffer, type TestContext } from './helpers.js';
import { detectMimeFromContent, verifyUploadContent } from '../src/services/storage.service.js';

let ctx: TestContext;

beforeAll(async () => {
  await resetDatabase();
  ctx = await bootstrapCompany('upload-sec');
});

const EXE_BYTES = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 0x90), Buffer.from([0x00, 0x01, 0x02])]);

describe('content-based upload verification (unit)', () => {
  it('detects real PDF, PNG, JPEG and CSV content', () => {
    expect(detectMimeFromContent(makePdfBuffer('x'))).toBe('application/pdf');
    expect(detectMimeFromContent(makePngBuffer())).toBe('image/png');
    expect(detectMimeFromContent(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]))).toBe('image/jpeg');
    expect(detectMimeFromContent(Buffer.from('date,amount\n2026-01-01,100\n'))).toBe('text/csv');
  });

  it('rejects executables / binaries regardless of the declared type', () => {
    expect(detectMimeFromContent(EXE_BYTES)).toBeNull();
    expect(() => verifyUploadContent('application/pdf', EXE_BYTES)).toThrow(/does not match/);
  });

  it('rejects a PNG declared as a PDF and a PDF declared as a PNG', () => {
    expect(() => verifyUploadContent('application/pdf', makePngBuffer())).toThrow(/does not match/);
    expect(() => verifyUploadContent('image/png', makePdfBuffer('x'))).toThrow(/does not match/);
  });

  it('rejects disallowed declared types even when content is plain text', () => {
    expect(() => verifyUploadContent('text/html', Buffer.from('<script>alert(1)</script>'))).toThrow(/Unsupported/);
  });

  it('accepts image/jpg as a JPEG alias', () => {
    expect(verifyUploadContent('image/jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]))).toBe('image/jpeg');
  });
});

describe('POST /api/v1/invoices/upload content verification', () => {
  it('rejects an executable disguised as application/pdf with 400 and stores nothing', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .attach('invoices', EXE_BYTES, { filename: 'invoice.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/does not match/);
  });

  it('still accepts a genuine PDF', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/invoices/upload')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .attach('invoices', makePdfBuffer('Tax Invoice UPL-1 Vendor INR 1000'), { filename: 'ok.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.invoices[0].file.mimeType).toBe('application/pdf');
  });
});
