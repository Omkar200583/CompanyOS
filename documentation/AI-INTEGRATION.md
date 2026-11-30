# AI Engine Integration (LangGraph)

Architecture: **Browser → Backend → AI engine**. The browser never talks to the
engine directly. The engine is a TypeScript service on :8000 (internal network
recommended) exposing `/api/v1/*` behind a constant-time shared-secret check
(`x-service-secret: AI_ENGINE_SECRET`, identical in `backend/.env` and
`ai-engine/.env`).

## Agents & graph

The LangGraph company workflow has **10 nodes** fed by 8 agents:
manager, document, verification, human_review, finance, compliance,
human_approval, reporting, client_success, domain_specialist
(`ai-engine/src/graph/graph.nodes.ts`). The manager agent plans, routes and
aggregates; human-in-the-loop interrupts pause execution for review/approval.
12 tools back the agents (extraction, duplicate detection, financial
calculations, vendor/invoice search, compliance checks, reporting, audit…).

## Request flow (A2)

```
Customer request → backend validation (Zod, subscription/quota)
→ service classification (serviceDomain → agent selection)
→ POST /api/v1/agents/execute (backend → engine, secret header)
→ LangGraph agent execution (structured result)
→ backend persistence (AgentExecutionModel + deliverable report)
→ human review (workbench) → approval → business execution
```

Agent selection for the eight services: domain specialists for
ACCOUNTING / TAX_GST / PAYROLL / INSURANCE / RECRUITMENT; catalog-configured
agents otherwise (`configMetadata.defaultAgent`, default `client_success`).

## Execution tracking

Local mirror `AgentExecutionModel` records: `executionId`, `companyId`,
`workflowType`, `status` (`queued|running|waiting_for_input|completed|failed|timeout`),
`result`, `error`, `history`, **`retryCount`, `failureReason`,
`startedAt`, `completedAt`** (processing duration derivable), `lastSyncedAt`.
`GET /agents/executions/:id` syncs from the engine before responding.
`POST /agents/executions/:id/retry` restarts a failed invoice-processing run
(increments the original record's `retryCount`, starts a fresh execution).

## Failure & timeout behaviour

- Engine unreachable / workflow error → job `FAILED` + `failureReason`, API 502,
  customer sees Retry; re-submitting re-runs. **Nothing is faked** — the engine
  going down can never produce a fake "completed" deliverable.
- LLM provider: with `GROQ_API_KEY` set the engine calls the live model; without
  it, documented deterministic fallbacks run and are labelled as such
  (`groqLLM: not-configured (deterministic fallbacks active)` in `/health`).
  The engine's own tests always run the deterministic path so CI never depends
  on network/model availability; the Groq path needs a real key to exercise.
- Human interrupts (`waiting_for_input`) mirror into backend approvals; resume
  only through `/approvals/:id/approve|reject` or `/agents/executions/:id/resume`
  (human-review type), so approval ledgers stay consistent.

## Security

- Shared secret verified with a constant-time comparison on every engine request.
- No AI credentials exist in the frontend bundle; `GROQ_API_KEY` lives only in
  `ai-engine/.env`.
- Engine-to-backend callbacks use `BACKEND_URL`; the engine accepts only
  secret-carrying callers (all its routes except `/health`).
