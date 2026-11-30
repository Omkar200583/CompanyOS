# CompanyOS AI Engine

The independent multi-agent AI service of CompanyOS (port **8000**), built with **Node.js + TypeScript + Express + LangGraph.js + LangChain.js + Groq**.

It understands finance requests, orchestrates seven specialized agents over a LangGraph workflow, uses 12 real LangChain tools backed by MongoDB, pauses for human review/approval, and returns structured JSON results with audit logs.

Full documentation: [`docs/INDEX.md`](../docs/INDEX.md) — architecture, all 7 agents, the 12-tool catalog, workflows, LangChain/LangGraph/Groq guides, API reference, testing and deployment.

---

## 1. Quick start

```powershell
# Windows PowerShell
cd ai-engine
Copy-Item .env.example .env     # then edit .env (GROQ_API_KEY optional)
npm install
npm run dev                     # http://localhost:8000
```

```bash
# Linux / macOS
cd ai-engine
cp .env.example .env
npm install
npm run dev
```

Requires **Node.js >= 20** and a **MongoDB** database (`MONGO_URI`).
`GROQ_API_KEY` is **optional**: without it the engine runs its deterministic fallbacks (rule-based extraction, keyword intent routing) so everything stays testable offline.

Production:

```bash
npm run build   # emits dist/
npm start       # node dist/server.js (NODE_ENV=production requires AI_ENGINE_SECRET)
```

## 2. Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Liveness/readiness (public) |
| POST | `/api/v1/workflows/invoice-processing` | Full invoice workflow (`?wait=true` for synchronous runs) |
| POST | `/api/v1/workflows/monthly-report` | Monthly finance report workflow |
| GET | `/api/v1/workflows` | List executions (`?companyId=...`) |
| GET | `/api/v1/workflows/:executionId` | Execution status / result / pending interrupt |
| POST | `/api/v1/workflows/:executionId/resume` | Resume a paused workflow (human decision) |
| POST | `/api/v1/invoices` | Store invoice documents (base64 payloads) |
| POST | `/api/v1/agents/execute` | Free-form request routed by the Manager Agent |
| GET | `/api/v1/agents/status` | Registry of agents, tools, LLM state |
| POST | `/api/v1/agents/test` | Run one agent with a synthetic input |

All `/api/v1/*` routes require the shared secret header `x-service-secret: $AI_ENGINE_SECRET` — the engine is never exposed to public clients.

### Example

```powershell
$secret = "your-ai-engine-secret"
Invoke-RestMethod -Uri "http://localhost:8000/api/v1/agents/status" -Headers @{ "x-service-secret" = $secret }
```

```bash
curl -H "x-service-secret: $AI_ENGINE_SECRET" http://localhost:8000/api/v1/agents/status
```

## 3. Agents (7)

| Agent | LangGraph node(s) | Responsibility |
| --- | --- | --- |
| Manager | `manager` | Understands requests, plans steps, coordinates agents, aggregates results |
| Document Processing | `document` | PDF text layer + Tesseract OCR, extracts invoice fields (**missing = null, never hallucinated**) |
| Verification | `verification` | Deterministic field validation, exact integer-paise arithmetic, GSTIN/date checks, duplicate detection |
| Finance | `finance` | Decimal-safe totals, tax split, vendor/monthly summaries, budget comparison |
| Compliance | `compliance` | Screens against configured policy, creates approval requests (never legal/tax certification) |
| Approval | `human_review` + `human_approval` | Pauses the workflow for humans; **never auto-approves, never initiates payments** |
| Reporting | `reporting` | Structured JSON reports + final result aggregation |

## 4. Workflow

```
START -> manager -> document -> verification
  verification --(duplicate/invalid)--> human_review --> finance
  verification --(ok)-----------------> finance
  finance -> compliance
  compliance --(approval required)----> human_approval --> reporting
  compliance --(ok)-------------------> reporting
  reporting -> END
```

Human-in-the-loop nodes pause with LangGraph's `interrupt()` and resume via `Command({ resume })`.
Workflow state is checkpointed to MongoDB (`@langchain/langgraph-checkpoint-mongodb`), so executions survive restarts and can be resumed at any time.

## 5. Tools (12 real LangChain tools)

`search_invoices`, `get_invoice_details`, `extract_invoice_data`, `verify_invoice`, `check_duplicate_invoice`, `calculate_financial_summary`, `check_compliance_policy`, `create_approval_request`, `get_approval_status`, `generate_financial_report`, `search_vendor`, `create_audit_log`.

Each tool is created with `tool()` + a Zod schema, is scoped to a tenant (`companyId`) + actor (`userId`) + execution, returns a structured `{ ok, data | error }` envelope, records hash-chained audit entries, and performs real MongoDB operations — no demo data.

## 6. Tests (Vitest)

```bash
npm test        # 47 tests, incl. the 3-invoice scenario
npm run test:watch
```

Fixtures (`npm run fixtures`) generate deterministic synthetic invoice PDFs (and one rendered PNG "scan" for OCR):

- `invoice-a.pdf` — valid, total Rs 29,500
- `invoice-b.pdf` — duplicate of A (same vendor + invoice number)
- `invoice-c.pdf` — total Rs 75,000 → requires manager approval under the test policy (Rs 50,000)
- `invalid-invoice.pdf` — arithmetic mismatch
- `invoice-ocr.png` — scanned invoice image for Tesseract OCR

Tests run against an in-memory MongoDB (`mongodb-memory-server`) and always use the deterministic fallback paths (LLM off) so they are fully offline. Set `TEST_ALLOW_LLM=true` plus a real `GROQ_API_KEY` to exercise the Groq path as well.

## 7. Design notes

- **LLM optional**: extraction uses Groq structured output when `GROQ_API_KEY` is set; otherwise a deterministic rule-based parser handles the same job. The Manager Agent falls back to keyword intent routing.
- **Money is integer paise** everywhere arithmetic happens (`utils/money.ts`); UI-facing values convert to decimal rupees.
- **Documents are untrusted data**: prompts instruct the LLM to ignore embedded instructions; tools never follow invoice content.
- **Approval invariant**: only `interrupt()` + a human decision recorded by an authorized user can mark an invoice approved. No code path auto-approves or initiates payments.
- **Audit chain**: each company's audit log is hash-chained (`sha256(prevHash + entry)`), making tampering detectable.
- **Timeouts & recovery**: executions race a `WORKFLOW_TIMEOUT_MS` timer; stale `queued/running` executions are marked failed on boot so jobs can be re-submitted safely.
- **OCR**: `eng.traineddata` (tessdata_fast) is vendored in `resources/tessdata/` so OCR works offline. Scanned PDFs without a text layer should be uploaded as PNG/JPG images.
