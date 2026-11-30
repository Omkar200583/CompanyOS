import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { UnprocessableEntityError } from '../utils/errors.js';

/** Maximum characters of extracted text forwarded to agents (safety cap). */
const MAX_TEXT_LENGTH = 300_000;

/** Magic-byte check: uploaded documents are untrusted data — verify before parsing. */
export function isPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

export interface PdfTextResult {
  text: string;
  pages: number;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  hasEOL?: boolean;
}

/** Path to the standard-font data shipped with pdfjs-dist (silences warnings). */
function standardFontDataUrl(): string | undefined {
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve('pdfjs-dist/package.json');
    return pathToFileURL(path.join(path.dirname(pkgPath), 'standard_fonts') + path.sep).href;
  } catch {
    return undefined;
  }
}

/**
 * Extract the text layer of a PDF invoice using pdfjs-dist.
 * Lines are reconstructed from glyph coordinates so table rows (line items)
 * stay on one line. Throws for non-PDF data.
 */
export async function extractPdfText(buffer: Buffer): Promise<PdfTextResult> {
  if (!isPdfBuffer(buffer)) {
    throw new UnprocessableEntityError('File does not look like a valid PDF (missing %PDF- header)');
  }
  const doc = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    standardFontDataUrl: standardFontDataUrl(),
    verbosity: 0,
  }).promise;

  try {
    const pageTexts: string[] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      // Group items into visual lines by their y coordinate (PDF y grows up).
      const lines = new Map<number, { x: number; str: string }[]>();
      for (const item of content.items as TextItemLike[]) {
        const str = item.str ?? '';
        if (!str) continue;
        const y = Math.round((item.transform?.[5] ?? 0) / 2) * 2;
        const x = item.transform?.[4] ?? 0;
        const line = lines.get(y) ?? [];
        line.push({ x, str });
        lines.set(y, line);
      }
      const pageText = [...lines.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, items]) =>
          items
            .sort((a, b) => a.x - b.x)
            .map((i) => i.str)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim(),
        )
        .filter(Boolean)
        .join('\n');
      pageTexts.push(pageText);
      page.cleanup();
    }
    // eslint-disable-next-line no-control-regex -- NUL bytes are stripped from PDF text
    let text = pageTexts.join('\n').replace(/\u0000/g, '').trim();
    if (text.length > MAX_TEXT_LENGTH) {
      text = text.slice(0, MAX_TEXT_LENGTH);
    }
    return { text, pages: doc.numPages };
  } finally {
    await doc.destroy();
  }
}
