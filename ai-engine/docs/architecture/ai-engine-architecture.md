# AI Engine Architecture

Port **8000** · independent service · `src/app.ts` (Express app), `src/server.ts` (listen + graceful shutdown).

## Core components

| Layer | Location | Role |
|---|---|---|
| Agents | `src/agents/*.agent.ts` | 7 specialized agents; each node returns a state update + history entry |
| Tools | `src/tools/*.tool.ts` | 12 real LangChain tools (`tool()` + Zod schemas) backed by MongoDB |
| Graph | `src/graph/companyos.graph.ts` | builds the `StateGraph`; `graph.nodes.ts`, `graph.edges.ts`, `graph.conditions.ts` |
| State | `src/state/graph.state.ts` | typed `Annotation.Root` state with reducers (lastWins / mergeRecord / appendOnly) |
| Prompts | `src/prompts/*.prompt.ts` | system/user prompts per agent (LLM path only) |
| Services | `src/services/*` | llm, pdf, ocr, extraction, invoice store, workflow orchestration, database |
| Schemas | `src/schemas/*` | invoice, agent and workflow Zod schemas (shared contracts) |
| Routes | `src/routes/*` | workflows + agents HTTP API (service-secret protected) |
| Middleware | `src/middleware/*` | error handler, service auth |
| Models | `src/models/*` | invoice, vendor, approval, policy, workflow-execution, audit-log |

## Processing pipeline

```
Input -> manager -> document -> verification --(duplicate/invalid)--> human_review
                                             |
                                             v
                                          finance -> compliance --(requiresApproval)--> human_approval
                                             |                                            |
                                             v____________________________________________|
                                                          reporting -> END
```

8 LangGraph nodes implement the 7 agents (the Approval Agent appears as `human_review` and `human_approval` interrupt nodes). Conditional edges live in `graph.conditions.ts`:

- `routeAfterVerification` → `human_review` when invoices are flagged duplicate/invalid, else `finance`
- `routeAfterCompliance` → `human_approval` when any invoice `requiresApproval`, else `reporting`

## LLM vs deterministic code

- Groq (`llama-3.3-70b-versatile`) powers intent planning, structured extraction assistance and report narratives.
- **Deterministic TypeScript owns the money**: arithmetic in integer paise, duplicate matching, policy rules, approval thresholds. LLM output is parsed via Zod (`invokeStructured`) and is never an authoritative financial record.
- Without `GROQ_API_KEY` the engine runs rule-based extraction and keyword intent routing — fully functional offline.

## Durability

- Every checkpoint is persisted with `MongoDBSaver` (`@langchain/langgraph-checkpoint-mongodb`) → interrupted workflows (human review/approval) survive restarts.
- Execution records (`workflowexecutions`) track status, interrupt, result, error and per-node history.
- Workflow-level timeout (`WORKFLOW_TIMEOUT_MS`) and per-LLM-request timeout (`LLM_REQUEST_TIMEOUT_MS`) guard against hangs.

## HTTP surface

`GET /health` (public) · `POST /api/v1/invoices` · `POST /api/v1/workflows/invoice-processing` · `POST /api/v1/workflows/monthly-report` · `GET /api/v1/workflows` · `GET /api/v1/workflows/:executionId` · `POST /api/v1/workflows/:executionId/resume` · `POST /api/v1/agents/execute` · `GET /api/v1/agents/status` · `POST /api/v1/agents/test` — all `/api/v1/*` require `x-service-secret`. Details: [`api/ai-engine-api.md`](api/ai-engine-api.md).
