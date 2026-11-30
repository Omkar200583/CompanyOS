import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import type { IUser } from '../src/models/user.model.js';

/** A minimal valid single-page PDF with extractable text. */
export function makePdfBuffer(text: string): Buffer {
  const content = `
BT /F1 12 Tf 40 760 Td (${text.replace(/[()\\]/g, ' ')}) Tj ET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${content.length} >>\nstream${content}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const object of objects) {
    offsets.push(pdf.length);
    pdf += object;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export function makePngBuffer(): Buffer {
  // 1x1 transparent PNG
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
}

export interface TestContext {
  app: Express;
  adminToken: string;
  admin: { id: string; email: string };
  companyId: string;
  managerToken: string;
  manager: { id: string; email: string };
}

/** Registers a user, creates a company, and returns auth details. */
export async function bootstrapCompany(prefix: string): Promise<TestContext> {
  const app = createApp();
  const adminEmail = `${prefix}-admin@example.com`;
  const managerEmail = `${prefix}-manager@example.com`;

  const register = await request(app).post('/api/v1/auth/register').send({
    name: `${prefix} Admin`,
    email: adminEmail,
    password: 'Passw0rd!123',
  });
  if (register.status !== 201) throw new Error(`register failed: ${JSON.stringify(register.body)}`);
  const adminToken = register.body.token as string;
  const adminId = register.body.user.id as string;

  const company = await request(app).post('/api/v1/companies').set('Authorization', `Bearer ${adminToken}`).send({
    name: `${prefix} Pvt Ltd`,
    gstin: '27AAAPZ1234C1ZV',
    settings: { approvalThresholdRupees: 50000 },
  });
  if (company.status !== 201) throw new Error(`company create failed: ${JSON.stringify(company.body)}`);
  const companyId = company.body.company._id as string;

  const manager = await request(app).post('/api/v1/users').set('Authorization', `Bearer ${adminToken}`).send({
    name: `${prefix} Manager`,
    email: managerEmail,
    password: 'Passw0rd!123',
    role: 'manager',
  });
  if (manager.status !== 201) throw new Error(`manager create failed: ${JSON.stringify(manager.body)}`);

  const login = await request(app).post('/api/v1/auth/login').send({ email: managerEmail, password: 'Passw0rd!123' });
  if (login.status !== 200) throw new Error(`manager login failed: ${JSON.stringify(login.body)}`);

  return {
    app,
    adminToken,
    admin: { id: adminId, email: adminEmail },
    companyId,
    managerToken: login.body.token as string,
    manager: { id: manager.body.user.id as string, email: managerEmail },
  };
}

/** Uploads one invoice PDF and returns the created invoice record. */
export async function uploadInvoice(
  app: Express,
  token: string,
  fileName: string,
  text: string,
): Promise<{ id: string; status: string; [key: string]: unknown }> {
  const response = await request(app)
    .post('/api/v1/invoices/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('invoices', makePdfBuffer(text), { filename: fileName, contentType: 'application/pdf' });
  if (response.status !== 201) throw new Error(`upload failed: ${JSON.stringify(response.body)}`);
  return response.body.invoices[0];
}
