/**
 * Generates synthetic invoice fixtures for the Vitest suite:
 *   tests/fixtures/invoice-a.pdf       valid, grand total Rs 29,500
 *   tests/fixtures/invoice-b.pdf       duplicate of A (same vendor + number)
 *   tests/fixtures/invoice-c.pdf       grand total Rs 75,000 -> needs approval
 *   tests/fixtures/invoice-ocr.pdf     source PDF for the scanned-image fixture
 *   tests/fixtures/invoice-ocr.png     rendered scan (OCR test input)
 *   tests/fixtures/invalid-invoice.pdf arithmetic mismatch -> invalid
 *
 * Usage: npm run fixtures
 * The OCR PNG requires pdftoppm (poppler-utils) when regenerating.
 *
 * PDFs are built with a minimal, uncompressed, classic-structure writer so
 * every parser (including the old pdf.js inside pdf-parse) can read them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../tests/fixtures');
fs.mkdirSync(OUT_DIR, { recursive: true });

function escapePdfText(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildPdf(lines) {
  const pageSize = '[0 0 595 842]';
  let y = 800;
  const ops = ['BT', '/F1 11 Tf', '14 TL', `40 ${y} Td`];
  for (const line of lines) {
    const isHeading = line.startsWith('##');
    const text = escapePdfText(line.replace(/^##\s*/, ''));
    if (isHeading) {
      ops.push('/F2 14 Tf');
      ops.push(`(${text}) Tj`, 'T*');
      ops.push('/F1 11 Tf');
    } else {
      ops.push(`(${text}) Tj`, 'T*');
    }
    y -= 14;
  }
  ops.push('ET');
  const content = ops.join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((obj, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const invoiceA = [
  '## TAX INVOICE',
  'Nimbus Supplies Pvt Ltd',
  'GSTIN: 27AABCU9603R1ZM',
  'Invoice Number: NS-2026-0042',
  'Invoice Date: 05/11/2026',
  'Due Date: 05/12/2026',
  '',
  'Item                          Qty    Rate          Amount',
  'Server Rack 19in              2      8,000.00      16,000.00',
  'Cat6 Cable Box 150m           90     100.00        9,000.00',
  '',
  'Subtotal: Rs 25,000.00',
  'Taxable Amount: Rs 25,000.00',
  'CGST (9%): Rs 2,250.00',
  'SGST (9%): Rs 2,250.00',
  'Total Tax: Rs 4,500.00',
  'Grand Total: Rs 29,500.00',
  'Currency: INR',
];

// Same vendor + invoice number as A (duplicate), slightly different content
// so the file checksum differs and the vendor+number match path is exercised.
const invoiceB = [
  '## TAX INVOICE',
  'Nimbus Supplies Pvt Ltd',
  'GSTIN: 27AABCU9603R1ZM',
  'Invoice Number: NS-2026-0042',
  'Invoice Date: 05/11/2026',
  'Due Date: 05/12/2026',
  'PO Number: PO-778812',
  '',
  'Item                          Qty    Rate          Amount',
  'Server Rack 19in              2      8,000.00      16,000.00',
  'Cat6 Cable Box 150m           90     100.00        9,000.00',
  '',
  'Subtotal: Rs 25,000.00',
  'Taxable Amount: Rs 25,000.00',
  'CGST (9%): Rs 2,250.00',
  'SGST (9%): Rs 2,250.00',
  'Total Tax: Rs 4,500.00',
  'Grand Total: Rs 29,500.00',
  'Currency: INR',
];

// Above the test-policy approval threshold (Rs 50,000).
const invoiceC = [
  '## TAX INVOICE',
  'Kaveri Enterprises',
  'GSTIN: 29AAECK1234F1Z5',
  'Invoice Number: KV-2026-0177',
  'Invoice Date: 10/11/2026',
  'Due Date: 10/12/2026',
  '',
  'Item                          Qty    Rate          Amount',
  'Industrial UPS 15kVA          1      45,559.32     45,559.32',
  'Precision AC Unit             2      9,000.00      18,000.00',
  '',
  'Subtotal: Rs 63,559.32',
  'Taxable Amount: Rs 63,559.32',
  'IGST (18%): Rs 11,440.68',
  'Total Tax: Rs 11,440.68',
  'Grand Total: Rs 75,000.00',
  'Currency: INR',
];

// Small invoice used for the OCR (scanned image) test.
const invoiceOcr = [
  '## TAX INVOICE',
  'Aravali Traders',
  'GSTIN: 24AAECA1234B1Z9',
  'Invoice Number: AT-2026-0099',
  'Invoice Date: 12/11/2026',
  'Due Date: 12/12/2026',
  '',
  'Item                          Qty    Rate          Amount',
  'Steel Shelving Unit           4      2,600.00      10,400.00',
  '',
  'Subtotal: Rs 10,600.00',
  'Taxable Amount: Rs 10,600.00',
  'CGST (9%): Rs 870.00',
  'SGST (9%): Rs 870.00',
  'Total Tax: Rs 1,740.00',
  'Grand Total: Rs 12,340.00',
  'Currency: INR',
];

// Arithmetic mismatch: subtotal + tax != grand total.
const invoiceInvalid = [
  '## TAX INVOICE',
  'Fallon Office Supplies',
  'GSTIN: 07AAFCF5678K1Z2',
  'Invoice Number: FO-2026-0311',
  'Invoice Date: 08/11/2026',
  'Due Date: 08/12/2026',
  '',
  'Item                          Qty    Rate          Amount',
  'Paper Reams A4                20     500.00        10,000.00',
  '',
  'Subtotal: Rs 10,000.00',
  'Taxable Amount: Rs 10,000.00',
  'CGST (9%): Rs 500.00',
  'SGST (9%): Rs 500.00',
  'Total Tax: Rs 1,000.00',
  'Grand Total: Rs 12,999.00',
  'Currency: INR',
];

async function main() {
  fs.writeFileSync(path.join(OUT_DIR, 'invoice-a.pdf'), await buildPdf(invoiceA));
  fs.writeFileSync(path.join(OUT_DIR, 'invoice-b.pdf'), await buildPdf(invoiceB));
  fs.writeFileSync(path.join(OUT_DIR, 'invoice-c.pdf'), await buildPdf(invoiceC));
  fs.writeFileSync(path.join(OUT_DIR, 'invalid-invoice.pdf'), await buildPdf(invoiceInvalid));
  const ocrPdf = path.join(OUT_DIR, 'invoice-ocr.pdf');
  fs.writeFileSync(ocrPdf, await buildPdf(invoiceOcr));

  // Render the OCR source PDF to a PNG "scan" with pdftoppm (poppler-utils).
  const pngPath = path.join(OUT_DIR, 'invoice-ocr.png');
  try {
    execFileSync('pdftoppm', ['-r', '200', '-png', '-gray', ocrPdf, pngPath.replace(/\.png$/, '')], { stdio: 'ignore' });
    // pdftoppm may add a page suffix (invoice-ocr-1.png); normalize the name.
    const suffixed = pngPath.replace(/\.png$/, '-1.png');
    if (!fs.existsSync(pngPath) && fs.existsSync(suffixed)) {
      fs.renameSync(suffixed, pngPath);
    }
    console.log('OCR fixture PNG rendered:', pngPath);
  } catch (error) {
    console.warn('pdftoppm unavailable; skipping OCR PNG rendering (tests will skip OCR):', error.message);
  }

  console.log('Fixtures written to', OUT_DIR);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
