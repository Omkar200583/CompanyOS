import { createHash } from 'node:crypto';

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 110);
}

function wrapLines(text: string, maxLen = 88): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxLen) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface GeneratedPdfDeliverable {
  fileName: string;
  mimeType: 'application/pdf';
  buffer: Buffer;
  sizeBytes: number;
  checksum: string;
  generatedAt: string;
}

/**
 * Generates a valid, standards-compliant PDF 1.4 binary for signed-off client deliverables
 * including cryptographic audit hash, deterministic calculator trace, and expert authorization attestation.
 */
export function buildSignedOffDeliverablePdf(deliverable: {
  id: string;
  serviceRequestId: string;
  firmId: string;
  clientCompanyId: string;
  title: string;
  summary: string;
  auditHash: string;
  deliveryStatus: string;
  completedAt?: Date | string | null;
  domainAssessment?: Record<string, any> | null;
  expertSignOff?: {
    signedOffBy?: string | null;
    signedOffRole?: string | null;
    signedOffAt?: Date | string | null;
    notes?: string | null;
    status?: string;
  } | null;
}): GeneratedPdfDeliverable {
  const generatedAt = new Date().toISOString();
  const signOff = deliverable.expertSignOff ?? { status: 'pending' };
  const calcTrace = deliverable.domainAssessment?.calculatorTrace as Record<string, any> | undefined;
  const calcLines: string[] = [];

  if (calcTrace) {
    calcLines.push(
      '--------------------------------------------------------------------------------',
      `DETERMINISTIC CALCULATOR: ${calcTrace.calculatorId} (v${calcTrace.version || '1.0.0'})`,
      `Calculator SHA-256 Hash: ${calcTrace.auditHash || 'N/A'}`,
    );
    const outputs = (calcTrace.outputs || {}) as Record<string, unknown>;
    const scalarEntries = Object.entries(outputs)
      .filter(([, v]) => typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean')
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${String(v)}`);
    if (scalarEntries.length) {
      calcLines.push(...wrapLines(`Verified Metrics: ${scalarEntries.join(' | ')}`, 88));
    }
    const warnings = Array.isArray(calcTrace.warnings) ? calcTrace.warnings : [];
    if (warnings.length) {
      calcLines.push(...wrapLines(`Policy Flags: ${warnings.join('; ')}`, 88));
    }
  }

  const headerLines = [
    'COMPANYOS AI FIRM - SIGNED-OFF CLIENT DELIVERABLE REPORT',
    `Deliverable ID: ${deliverable.id} | Request ID: ${deliverable.serviceRequestId}`,
    `Firm Tenant: ${deliverable.firmId} | Client Tenant: ${deliverable.clientCompanyId}`,
    `Report Title: ${deliverable.title}`,
    `Delivery Status: ${deliverable.deliveryStatus} | Sign-Off: ${(signOff.status ?? 'pending').toUpperCase()}`,
    `Completed At: ${deliverable.completedAt ? new Date(deliverable.completedAt).toISOString() : 'Pending'}`,
    `Report SHA-256 Hash: ${deliverable.auditHash}`,
    `Signed Off By: ${signOff.signedOffBy ?? 'N/A'} (${signOff.signedOffRole ?? 'N/A'}) at ${signOff.signedOffAt ? new Date(signOff.signedOffAt).toISOString() : 'N/A'}`,
    '--------------------------------------------------------------------------------',
    'EXECUTIVE SUMMARY:',
    ...wrapLines(deliverable.summary, 88),
    ...calcLines,
    '--------------------------------------------------------------------------------',
    'EXPERT REVIEWER ATTESTATION NOTES:',
    ...(signOff.notes ? wrapLines(signOff.notes, 88) : ['No reviewer notes recorded.']),
  ];

  const streamParts: string[] = ['BT', '/F1 10 Tf', '42 752 Td', '14 TL'];
  headerLines.slice(0, 50).forEach((line, idx) => {
    const safe = escapePdfText(line);
    if (idx === 0) {
      streamParts.push(`(${safe}) Tj`);
    } else {
      streamParts.push(`T* (${safe}) Tj`);
    }
  });
  streamParts.push('ET');
  const contentStream = streamParts.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'latin1')} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const buffer = Buffer.from(pdf, 'latin1');
  const checksum = createHash('sha256').update(buffer).digest('hex');

  return {
    fileName: `deliverable-${deliverable.serviceRequestId}.pdf`,
    mimeType: 'application/pdf',
    buffer,
    sizeBytes: buffer.byteLength,
    checksum,
    generatedAt,
  };
}
