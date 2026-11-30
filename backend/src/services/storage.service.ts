import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { BadRequestError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Disk storage service for uploaded documents.
 * Invoice uploads live under DATA_DIR/uploads/<companyId>/.
 * Service request vault documents live under DATA_DIR/uploads/<firmId>/<clientCompanyId>/<serviceRequestId>/.
 */
const UPLOAD_ROOT = path.resolve(env.DATA_DIR, 'uploads');
const UPLOAD_ROOT_PREFIX = UPLOAD_ROOT.endsWith(path.sep) ? UPLOAD_ROOT : `${UPLOAD_ROOT}${path.sep}`;

function isInsideUploadRoot(filePath: string): boolean {
  const resolved = path.resolve(filePath);
  return resolved.startsWith(UPLOAD_ROOT_PREFIX);
}

export function ensureCompanyDir(companyId: string): string {
  const dir = path.join(UPLOAD_ROOT, sanitizeSegment(companyId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function ensureServiceRequestDir(
  firmId: string,
  clientCompanyId: string,
  serviceRequestId: string,
): string {
  const dir = path.join(
    UPLOAD_ROOT,
    sanitizeSegment(firmId),
    sanitizeSegment(clientCompanyId),
    sanitizeSegment(serviceRequestId),
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitizeSegment(segment: string): string {
  const clean = segment.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean || clean !== segment) throw new BadRequestError('Invalid tenant identifier for storage');
  return clean;
}

const SAFE_EXTENSIONS = new Map([
  ['application/pdf', '.pdf'],
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['text/csv', '.csv'],
  ['application/vnd.ms-excel', '.csv'],
]);


/**
 * Content-based file type detection. The client-declared Content-Type (and the
 * file extension) are attacker controlled, so every upload is verified against
 * its actual leading bytes before it touches the disk.
 */
export function detectMimeFromContent(buffer: Buffer): string | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (looksLikeCsvText(buffer)) return 'text/csv';
  return null;
}

/** Plain UTF-8 text with no control bytes (CSV has no magic number). */
function looksLikeCsvText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (!sample.length) return false;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) return false;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample);
  } catch {
    // A multi-byte char may be cut at the sample boundary; only fail if the whole file is invalid.
    if (buffer.length <= sample.length) return false;
  }
  return true;
}

function normalizeMime(mime: string): string {
  const m = mime.toLowerCase().split(';')[0].trim();
  if (m === 'image/jpg') return 'image/jpeg';
  if (m === 'application/vnd.ms-excel') return 'text/csv';
  return m;
}

/**
 * Returns the verified MIME type or throws 400. The declared type must be an
 * allowed type AND must match what the bytes really are.
 */
export function verifyUploadContent(declaredMime: string, buffer: Buffer): string {
  const declared = normalizeMime(declaredMime || '');
  if (!SAFE_EXTENSIONS.has(declared) && !SAFE_EXTENSIONS.has(declaredMime)) {
    throw new BadRequestError(`Unsupported mime type: ${declaredMime}`);
  }
  const actual = detectMimeFromContent(buffer);
  if (!actual || actual !== declared) {
    throw new BadRequestError(
      `File content does not match its declared type (${declaredMime}). Upload a genuine PDF, PNG, JPEG${declared === 'text/csv' ? ' or CSV' : ''} file.`,
    );
  }
  return actual;
}

export interface StoredUpload {
  originalName: string;
  storedName: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
}

export function saveUpload(input: { companyId: string; originalName: string; mimeType: string; buffer: Buffer }): StoredUpload {
  if (!input.buffer?.length) throw new BadRequestError('Empty file upload');
  const verifiedMime = verifyUploadContent(input.mimeType, input.buffer);
  const ext = SAFE_EXTENSIONS.get(verifiedMime);
  if (!ext || ext === '.csv') throw new BadRequestError(`Unsupported mime type: ${input.mimeType}`);
  const dir = ensureCompanyDir(input.companyId);
  const storedName = `${randomUUID()}${ext}`;
  const filePath = path.join(dir, storedName);
  fs.writeFileSync(filePath, input.buffer);
  const checksum = createHash('sha256').update(input.buffer).digest('hex');
  logger.debug({ storedName, sizeBytes: input.buffer.length }, 'Invoice file stored');
  return {
    originalName: input.originalName.slice(0, 255),
    storedName,
    path: filePath,
    mimeType: verifiedMime,
    sizeBytes: input.buffer.length,
    checksum,
  };
}

export function saveServiceRequestDocument(input: {
  firmId: string;
  clientCompanyId: string;
  serviceRequestId: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}): StoredUpload {
  if (!input.buffer?.length) throw new BadRequestError('Empty file upload');
  const verifiedMime = verifyUploadContent(input.mimeType, input.buffer);
  const ext = SAFE_EXTENSIONS.get(verifiedMime);
  if (!ext) throw new BadRequestError(`Unsupported mime type: ${input.mimeType}`);
  const dir = ensureServiceRequestDir(input.firmId, input.clientCompanyId, input.serviceRequestId);
  const storedName = `${randomUUID()}${ext}`;
  const filePath = path.join(dir, storedName);
  fs.writeFileSync(filePath, input.buffer);
  const checksum = createHash('sha256').update(input.buffer).digest('hex');
  logger.debug({ storedName, sizeBytes: input.buffer.length }, 'Service request document stored');
  return {
    originalName: input.originalName.slice(0, 255),
    storedName,
    path: filePath,
    mimeType: verifiedMime,
    sizeBytes: input.buffer.length,
    checksum,
  };
}

export function readFile(filePath: string): Buffer {
  const resolved = path.resolve(filePath);
  if (!isInsideUploadRoot(resolved)) {
    throw new BadRequestError('Invalid file path');
  }
  return fs.readFileSync(resolved);
}

export function deleteFile(filePath: string): void {
  try {
    const resolved = path.resolve(filePath);
    if (!isInsideUploadRoot(resolved)) return;
    fs.rmSync(resolved, { force: true });
  } catch (error) {
    logger.warn({ error }, 'Failed to delete upload file');
  }
}
