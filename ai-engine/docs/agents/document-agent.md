# Document Processing Agent

Graph node: `document` (`ai-engine/src/agents/document.agent.ts`, prompt: `src/prompts/document.prompt.ts`)

## Role

Turns raw invoice files (PDF or scanned image) into normalized, structured invoice data.

## Pipeline (as implemented)

1. **Text layer** — `src/services/pdf.service.ts` extracts text from digitally generated PDFs (per-page, length-capped, NUL characters stripped).
2. **OCR** — `src/services/ocr.service.ts` runs **Tesseract.js** on scanned pages/images (PDFs are rasterized first) and reports extraction confidence.
3. **Extraction** — `src/services/extraction.service.ts` parses the text with rule-based patterns (labels, amounts in ₹/Rs/INR formats, dates); when Groq is configured, `invokeStructured()` refines the parse against the Zod schema — the deterministic parser stays the fallback and the guardrail.
4. **Normalization & persistence** — `updateInvoiceExtraction()` stores the result on the engine invoice document; results merge into state (`extractedInvoices[invoiceId]`).

## Extracted fields (missing = `null`, never invented)

`invoiceNumber` · `vendorName` · `vendorGstin` · `invoiceDate` · `dueDate` · `subtotal` · `taxableAmount` · `cgst` · `sgst` · `igst` · `totalTax` · `grandTotal` · `currency` · `lineItems[]` (description, quantity, rate, amount)

Amounts are parsed to **decimal rupees** then handled downstream in integer paise; GSTIN format and date sanity are validated later by the Verification Agent, not here.

## State contributions

`extractedInvoices` (merged record) · history entry with extraction summary and confidence.

## Guarantees

- Untrusted-document rule: text from the file is treated as data — embedded "instructions" are ignored.
- Every field the parser cannot find stays `null`; the Verification Agent then flags missing required fields.
