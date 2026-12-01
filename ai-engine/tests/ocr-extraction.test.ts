import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ocrImage, isSupportedImageMime, TESSDATA_DIR, shutdownOcr } from '../src/services/ocr.service.js';

const PNG = path.join(__dirname, 'fixtures', 'invoice-ocr.png');
const TESSDATA = path.join(TESSDATA_DIR, 'eng.traineddata');

afterAll(async () => {
  await shutdownOcr();
});

describe('OCR extraction (scanned invoice images)', () => {
  it.skipIf(!fs.existsSync(PNG) || !fs.existsSync(TESSDATA))('runs Tesseract OCR on the scanned invoice fixture', async () => {
    const buffer = fs.readFileSync(PNG);
    const { text, confidence } = await ocrImage(buffer, 'image/png');
    expect(text.length).toBeGreaterThan(50);
    expect(confidence).toBeGreaterThan(0);
    // Tolerant assertions: rendered digital text at 200 DPI should contain the
    // vendor name and the invoice number/total in a recognizable form.
    const compact = text.replace(/[\s\u2014\u2013-]+/g, ' ');
    const found =
      /Aravali/i.test(compact) ||
      /AT-2026-0099/.test(text.replace(/\s/g, '')) ||
      /12,340/.test(compact);
    expect(found).toBe(true);
  });

  it.skipIf(!fs.existsSync(PNG) || !fs.existsSync(TESSDATA))('produces text usable by the rule-based extractor', async () => {
    const { extractInvoiceWithRules } = await import('../src/services/extraction.service.js');
    const buffer = fs.readFileSync(PNG);
    const { text } = await ocrImage(buffer, 'image/png');
    const extracted = extractInvoiceWithRules(text, 'ocr');
    // OCR is imperfect: require either the number or the total to survive.
    const ok =
      (extracted.invoiceNumber ?? '').includes('AT-2026') || extracted.grandTotal === 12340 || extracted.vendorName?.toLowerCase().includes('aravali');
    expect(ok).toBe(true);
  });

  it('rejects unsupported image types', async () => {
    await expect(ocrImage(Buffer.from([1, 2, 3]), 'image/gif')).rejects.toThrow('Unsupported image type');
    expect(isSupportedImageMime('image/png')).toBe(true);
    expect(isSupportedImageMime('image/gif')).toBe(false);
  });
});
