# AI Engine API

Base URL: `http://localhost:8000`. `GET /health` is public; **every `/api/v1/*` route requires the service secret header** `x-service-secret: $AI_ENGINE_SECRET` (enforced in `src/middleware/service-auth.middleware.ts`; missing/wrong → `401 {error:{code:'UNAUTHORIZED'}}`).

This API is for the **backend only** — never expose the engine to public clients.

## Health

| Method | Path | Description |
|---|---|---|
| GET | `/health` | `{status, service, version, env, uptimeSeconds, dependencies: {mongodb, groqLLM, checkpointBackend}, agents, tools}` |

## Invoices

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/invoices` | store invoice documents: `{companyId, userId, invoices: [{fileName, mimeType, contentBase64, sizeBytes?}], externalRefs?}` → `201 {ok, count, invoices: [{invoiceId, checksum}]}`. Per-file cap ~12 MB base64. |

## Workflows

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/workflows/invoice-processing` | `{companyId, userId, invoiceIds[]}` (+ optional inline `invoices[]`), `?wait=true` for synchronous → `202` (or `200` when completed) with the execution DTO |
| POST | `/api/v1/workflows/monthly-report` | `{companyId, userId, month?}` → completed execution with `result.report` |
| GET | `/api/v1/workflows` | list executions (`?companyId=&status=&workflowType=&limit=`) |
| GET | `/api/v1/workflows/:executionId` | execution DTO incl. `interrupt`, `result`, `error`, `history` (`?companyId=` scoped) |
| POST | `/api/v1/workflows/:executionId/resume` | validated resume value: `{type:'human_review', action:'continue'\|'exclude'}` or `{type:'human_approval', decisions:[{approvalId, decision, decidedBy, comment}]}` — wrong state → `409 WORKFLOW_STATE` |

## Agents

| Method | Path | Description |
|---|---|---|
| POST | `/api/v1/agents/execute` | `{companyId, userId, request, agent?, invoiceIds?}` — Manager-routed single task → execution DTO |
| GET | `/api/v1/agents/status` | registry: node descriptions, `TOOL_NAMES`, LLM mode |
| POST | `/api/v1/agents/test` | run one agent with a synthetic input (validated against the agent schema) |

## Execution DTO

```json
{
  "executionId": "uuid", "status": "queued|running|waiting_for_input|completed|failed|timeout",
  "workflowType": "invoice_processing", "companyId": "...", "userId": "...",
  "invoiceIds": ["engine-inv-ids"],
  "interrupt": null | { "type": "human_review", "flaggedInvoices": [...] }
                       | { "type": "human_approval", "approvals": [{ "approvalId", "amountPaise", "reason", "assignedRole" }] },
  "result": null | { "report": { "data": { "invoices": [...], "financeSummary": { "totals": { "grandTotalPaise": 470000 } }, "compliance": [...], "approvals": [...] } } },
  "error": null, "history": [ { "node": "manager", "summary": "...", "toolsUsed": ["..."], "at": "ISO" } ],
  "createdAt": "ISO", "updatedAt": "ISO"
}
```

## Errors

Structured `{error: {code, message}}`: `VALIDATION_ERROR` (Zod, 400) · `UNAUTHORIZED` (401) · `NOT_FOUND` (404) · `WORKFLOW_STATE`/conflict (409) · `PAYLOAD_TOO_LARGE` (413) · `INTERNAL_ERROR` (500). The backend maps these onto its own error taxonomy.

## Examples

```bash
export AES="your-service-secret"
curl -s localhost:8000/api/v1/agents/status -H "x-service-secret: $AES" | jq '.agents | length'

EXEC=$(curl -s -X POST localhost:8000/api/v1/workflows/invoice-processing \
  -H "x-service-secret: $AES" -H 'Content-Type: application/json' \
  -d '{"companyId":"<id>","userId":"<id>","invoiceIds":["eng-inv-1"]}' | jq -r .executionId)

curl -s localhost:8000/api/v1/workflows/$EXEC?companyId=<id> -H "x-service-secret: $AES" | jq .status
```

PowerShell equivalent: `Invoke-RestMethod -Uri "http://localhost:8000/api/v1/agents/status" -Headers @{ "x-service-secret" = $AES }`.
