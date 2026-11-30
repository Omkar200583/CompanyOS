import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { CompanyOSState } from '../src/state/graph.state.js';

/**
 * Shared test helpers: an authenticated supertest client for the AI Engine
 * and utilities to upload fixture invoices into a fresh tenant per test.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(__dirname, 'fixtures');

export const TEST_SECRET = 'test-service-secret';
export const app = createApp();

export function auth() {
  return { 'x-service-secret': TEST_SECRET };
}

export function newCompany(): string {
  return `company-${randomUUID()}`;
}

export function makeState(overrides: Partial<CompanyOSState> & Pick<CompanyOSState, 'executionId' | 'companyId' | 'userId' | 'workflowType'>): CompanyOSState {
  return {
    userRequest: '',
    requestedAgent: null,
    invoiceIds: [],
    month: null,
    plan: null,
    extractedInvoices: {},
    verificationResults: {},
    duplicateResults: {},
    financeSummary: null,
    complianceResults: {},
    pendingApprovals: [],
    report: null,
    reviewDecision: null,
    approvalDecisions: [],
    history: [],
    errors: [],
    ...overrides,
  };
}

export function fixtureBase64(fileName: string): string {
  return fs.readFileSync(path.join(FIXTURES_DIR, fileName)).toString('base64');
}

export interface UploadedInvoice {
  invoiceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  status: string;
}

export async function uploadInvoices(
  companyId: string,
  files: Array<{ fileName: string; mimeType?: string }>,
  userId = 'uploader-1',
): Promise<UploadedInvoice[]> {
  const res = await request(app)
    .post('/api/v1/invoices')
    .set(auth())
    .send({
      companyId,
      userId,
      invoices: files.map((f) => ({
        fileName: f.fileName,
        mimeType: f.mimeType ?? 'application/pdf',
        contentBase64: fixtureBase64(f.fileName),
      })),
    });
  if (res.status !== 201) {
    throw new Error(`Fixture upload failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return res.body.invoices as UploadedInvoice[];
}

export function startInvoiceProcessing(
  companyId: string,
  invoiceIds: string[],
  wait = true,
  userId = 'processor-1',
): request.Test {
  return request(app)
    .post(`/api/v1/workflows/invoice-processing?wait=${wait}`)
    .set(auth())
    .send({ companyId, userId, invoiceIds });
}

export function resumeWorkflowApi(
  executionId: string,
  companyId: string,
  body: Record<string, unknown>,
): request.Test {
  return request(app).post(`/api/v1/workflows/${executionId}/resume`).set(auth()).send({ companyId, ...body });
}
