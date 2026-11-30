import { createWorker, type Worker } from 'tesseract.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { UnprocessableEntityError } from '../utils/errors.js';

/**
 * OCR for scanned invoices (images). Tesseract.js runs fully in Node; the
 * `eng` traineddata is vendored in resources/tessdata so the service also
 * works offline. Rendered rasterization of text-only PDFs is not required:
 * image uploads (png/jpg/tiff/bmp) are OCR'd directly.
 */

const SUPPORTED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/tiff', 'image/bmp']);

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TESSDATA_DIR = path.join(PACKAGE_ROOT, 'resources', 'tessdata');

let workerPromise: Promise<Worker> | null = null;

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      langPath: TESSDATA_DIR,
      gzip: false,
      cachePath: path.join(env.DATA_DIR, 'tessdata-cache'),
      errorHandler: (e) => logger.warn({ error: String(e) }, 'tesseract worker error'),
    });
  }
  return workerPromise;
}

export function isSupportedImageMime(mime: string): boolean {
  return SUPPORTED_MIME.has(mime);
}

export interface OcrResult {
  text: string;
  confidence: number;
}

/** Run OCR on an image buffer. Throws for unsupported mime types. */
export async function ocrImage(buffer: Buffer, mime: string): Promise<OcrResult> {
  if (!isSupportedImageMime(mime)) {
    throw new UnprocessableEntityError(`Unsupported image type for OCR: ${mime}`);
  }
  const worker = await getWorker();
  const { data } = await worker.recognize(buffer);
  // eslint-disable-next-line no-control-regex -- NUL bytes are stripped from OCR output
  const text = (data.text ?? '').replace(/\u0000/g, '').trim();
  const confidence = typeof data.confidence === 'number' ? data.confidence : 0;
  logger.debug({ confidence, chars: text.length }, 'OCR completed');
  return { text, confidence };
}

/** Terminate the OCR worker (called on graceful shutdown / after tests). */
export async function shutdownOcr(): Promise<void> {
  if (workerPromise) {
    const worker = await workerPromise;
    await worker.terminate();
    workerPromise = null;
  }
}
