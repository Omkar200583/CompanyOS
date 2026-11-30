# Groq Integration

Provider: Groq LLM inference via `@langchain/groq` — wrapped in `src/services/llm.service.ts`.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `GROQ_API_KEY` | *(empty)* | **optional** — empty key = deterministic fallback mode |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | any Groq-hosted model id |
| `LLM_REQUEST_TIMEOUT_MS` | ~30000 | per-request timeout |

`isLLMConfigured()` gates every model call; `/health` and `GET /api/v1/agents/status` report the mode (`groqLLM: configured | not-configured (deterministic fallbacks active)`).

## Where the model is used

| Feature | Fallback without Groq |
|---|---|
| Manager intent classification / planning | keyword-based routing |
| Document extraction refinement | rule-based parser (`extraction.service.ts`) |
| Reporting narrative | omitted (numbers still complete) |

Nothing mission-critical depends on the model: extraction produces the same field set, verification/finance/compliance are pure TypeScript, and approvals are human.

## Security

- The key lives only in the AI Engine environment (`ai-engine/.env`); it is never sent to the backend, never appears in API responses, logs or reports.
- Invoice text sent to the model is untrusted document content — never executed, and responses are Zod-validated before use.

## Reliability handling (implemented)

- **Timeouts** — each call is bounded by `LLM_REQUEST_TIMEOUT_MS`; the workflow-level `WORKFLOW_TIMEOUT_MS` bounds the whole run.
- **Rate limits / model errors / invalid responses** — caught per node; structured output that fails Zod is discarded and the deterministic fallback takes over.
- **Audited degradation** — failures land in `state.errors` / execution `error` (status `failed`) rather than silent empty results.

## Swapping providers

All model access goes through `llm.service.ts` (`invokeText`, `invokeStructured`). To use another provider (OpenAI, local Ollama), replace the `ChatGroq` construction there — agents, tools, prompts and the graph stay unchanged.
