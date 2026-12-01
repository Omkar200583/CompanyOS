import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { getInvoiceById, appendAudit, updateInvoiceExtraction, upsertVendorFromInvoice } from '../services/invoice.service.js';
import { extractInvoiceFromText, emptyExtraction, type ExtractionSource } from '../services/extraction.service.js';
import { isPdfBuffer, extractPdfText } from '../services/pdf.service.js';
import { ocrImage, isSupportedImageMime } from '../services/ocr.service.js';
import { rupeesToPaise } from '../utils/money.js';

/**
 * extract_invoice_data: read the stored document, extract text (PDF text
 * layer) or run OCR (scanned image), normalize and validate the fields,
 * persist them and return the structured JSON. Missing info is null.
 */
export function createInvoiceExtractionTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const invoice = await getInvoiceById(ctx.companyId, input.invoiceId);

        // Idempotent: already extracted successfully.
        if (invoice.extraction && !input.forceReExtract) {
          return {
            ok: true as const,
            data: {
              invoiceId: input.invoiceId,
              extracted: invoice.extraction,
              cached: true,
              warnings: invoice.extraction.warnings ?? [],
            },
          };
        }

        if (!invoice.file?.contentBase64) {
          return toolError('extract_invoice_data', 'Invoice has no stored file content');
        }
        const buffer = Buffer.from(invoice.file.contentBase64, 'base64');
        const mime = invoice.file.mimeType;

        let documentText = '';
        let source: ExtractionSource = 'pdf_text';
        const warnings: string[] = [];

        if (mime === 'application/pdf') {
          if (!isPdfBuffer(buffer)) {
            warnings.push('File does not have a PDF header despite its mime type');
          } else {
            const { text, pages } = await extractPdfText(buffer);
            documentText = text;
            if (documentText.length < 30) {
              warnings.push(
                `PDF has no usable text layer (${pages} page(s), ${documentText.length} chars). Scanned PDFs must be uploaded as images (PNG/JPG) for OCR.`,
              );
            }
          }
        } else if (isSupportedImageMime(mime)) {
          source = 'ocr';
          const ocr = await ocrImage(buffer, mime);
          documentText = ocr.text;
          if (ocr.confidence < 40) {
            warnings.push(`OCR confidence low (${Math.round(ocr.confidence)}%); verify extracted values manually`);
          }
          if (documentText.length < 20) {
            warnings.push('OCR produced almost no text; image may be blank or unreadable');
          }
        } else {
          return toolError('extract_invoice_data', `Unsupported file type for invoice extraction: ${mime}`);
        }

        const extracted = documentText
          ? await extractInvoiceFromText(documentText, source)
          : emptyExtraction(source, warnings);

        const allWarnings = [...new Set([...warnings, ...extracted.warnings])];
        const finalExtracted = { ...extracted, warnings: allWarnings };

        await updateInvoiceExtraction(input.invoiceId, finalExtracted);

        // Register the vendor (without counting stats yet — verification decides).
        if (finalExtracted.vendorName) {
          await upsertVendorFromInvoice(ctx.companyId, {
            name: finalExtracted.vendorName,
            gstin: finalExtracted.vendorGstin,
            amountPaise: 0,
          });
        }

        await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          action: 'invoice.extracted',
          resourceType: 'invoice',
          resourceId: input.invoiceId,
          executionId: ctx.executionId,
          metadata: {
            extractionMethod: finalExtracted.extractionMethod,
            extractionSource: finalExtracted.extractionSource,
            invoiceNumber: finalExtracted.invoiceNumber,
            grandTotal: finalExtracted.grandTotal,
            warnings: allWarnings,
          },
        });

        return {
          ok: true as const,
          data: {
            invoiceId: input.invoiceId,
            extracted: finalExtracted,
            cached: false,
            warnings: allWarnings,
            vendorLedgerPaise: rupeesToPaise(finalExtracted.grandTotal),
          },
        };
      } catch (error) {
        return toolError('extract_invoice_data', error);
      }
    },
    {
      name: 'extract_invoice_data',
      description:
        'Extract structured invoice data (number, vendor, GSTIN, dates, subtotal, CGST/SGST/IGST, totals, line items) from a stored PDF or scanned image invoice. Missing fields are returned as null; nothing is hallucinated.',
      schema: z.object({
        invoiceId: z.string().min(1).describe('Invoice document id'),
        forceReExtract: z.boolean().optional().default(false).describe('Re-extract even if already extracted'),
      }),
    },
  );
}
