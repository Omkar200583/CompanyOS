# Document Processing

Services: `src/services/pdf.service.ts`, `src/services/ocr.service.ts`, `src/services/extraction.service.ts`. Orchestrated by the Document Agent.

## PDF text extraction

- Digitally generated PDFs are read per page; page text is joined, NUL characters stripped, total length capped (`MAX_TEXT_LENGTH`).
- Handles the classic uncompressed PDFs produced by `scripts/generate-fixtures.mjs` as well as typical text-layer invoices.

## OCR (scanned documents)

- `Tesseract.js` worker; scanned PDFs are rasterized to images first, PNG/JPEG uploads are OCR'd directly.
- Returns recognized text plus a **confidence** score (logged and stored with the extraction).
- Used automatically when the PDF text layer is empty/too short.

## Field extraction (`extraction.service.ts`)

Rule-based parser over the text, refined by the LLM when Groq is configured (`invokeStructured` against the Zod schema):

| Field | Notes |
|---|---|
| `invoiceNumber`, `invoiceDate`, `dueDate` | label-driven patterns, multiple date formats normalized |
| `vendorName`, `vendorGstin` | "From/Vendor/Seller" line, GSTIN structural pattern |
| `subtotal`, `taxableAmount`, `cgst`, `sgst`, `igst`, `totalTax`, `grandTotal` | amount formats `₹ / Rs. / INR` with thousands separators; stored as decimal rupees, processed as integer paise |
| `currency` | default INR |
| `lineItems[]` | description / qty / rate / amount rows |

## Guarantees

- **Missing = `null`** — an unparseable field is returned as `null`, never guessed (hallucination guard, asserted by tests).
- **Untrusted input** — document text is data only; embedded instructions are ignored.
- **Validation downstream** — the Verification Agent re-checks arithmetic, dates and GSTIN; the parser's output is never blindly trusted.
- `updateInvoiceExtraction()` persists the normalized result on the engine invoice document before verification runs.
