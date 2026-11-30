# LangGraph.js Guide

Packages: `@langchain/langgraph` + `@langchain/langgraph-checkpoint-mongodb`. Implementation: `src/graph/` (graph, nodes, edges, conditions), `src/state/graph.state.ts`, orchestration in `src/services/workflow.service.ts`.

## What LangGraph.js provides here

- **`StateGraph`** over the typed `CompanyOSState` annotation (explicit reducers: `lastWins`, `mergeRecord`, `appendOnly`, `append`) — every node returns a partial state update, never mutates shared objects.
- **Nodes** — 8 graph nodes implementing the 7 agents; each appends a history entry (`{node, agent, at, summary, toolsUsed}`).
- **Conditional edges** — `routeAfterVerification` and `routeAfterCompliance` decide the branch from state, not from prompts.
- **Checkpointing** — `MongoDBSaver` persists every super-step (`langgraph_checkpoint_*` collections): interrupts survive process restarts and each execution has its own thread (`executionId`).
- **Interrupts** — `interrupt(payload)` inside `human_review` / `human_approval` pauses the graph and surfaces the payload via the execution DTO (`status: waiting_for_input`).
- **Resume** — `Command({resume: value})` re-enters the paused node with the human decision; the graph runs to the next pause or `END`.

## How a run flows through `workflow.service.ts`

1. `startInvoiceProcessing(input, {wait})` — validates via Zod, creates the execution record, invokes the graph (background task or awaited with `wait=true`), applies a workflow-level timeout.
2. On terminal state: `aggregateResult()` builds `CompanyOSResult`, the execution record is updated (`completed` / `failed` / `timeout` + result/error/history).
3. `resumeWorkflow(executionId, companyId, resumeValue)` — validates the resume schema, checks the execution belongs to the company and is `waiting_for_input`, then resumes.
4. `getExecution` / `listExecutions` — DTOs for polling (the backend's job-based pattern relies on these).

## Rules encoded in the graph design

- The graph **always** routes through verification → finance → compliance; no path skips policy checks.
- Approval loops are only exit-able through validated human decisions; there is no "skip" edge.
- Errors are state (`errors[]`, execution `failed`), never silent.

## Testing hooks

`graph-routing.test.ts` proves the conditional branches; `workflow-resumption.test.ts` proves interrupt → checkpoint → resume; the live E2E (`scripts/run-e2e.sh`) exercises both interrupts against a real stack.
