# LangChain.js Guide

Packages: `@langchain/core` + `@langchain/groq` (see `ai-engine/package.json`). Integration lives in `src/services/llm.service.ts` and the prompts in `src/prompts/`.

## What LangChain.js is used for here

1. **Chat model** — `ChatGroq` (`model: GROQ_MODEL`, default `llama-3.3-70b-versatile`), created lazily only when `GROQ_API_KEY` is set (`isLLMConfigured()`); request timeout via `LLM_REQUEST_TIMEOUT_MS`.
2. **Structured output** — `invokeStructured(systemPrompt, userPrompt, zodSchema)`: the model's response is parsed against a Zod schema; invalid output is treated as a failure and the deterministic fallback runs instead.
3. **Text generation** — `invokeText()` for the Manager's intent classification and the Reporting Agent's narrative.
4. **Tools** — LangChain's `tool()` factory wraps every business capability with a Zod schema (see [tools-catalog.md](../tools/tools-catalog.md)); the same abstractions would let agents call tools in model loops, while this repo uses them as validated, agent-invoked services inside deterministic graph nodes.

## Prompts (`src/prompts/*`)

One module per agent (manager, document, verification, finance, compliance, reporting). Conventions:

- System prompts define role + boundaries ("never invent invoice information", "never approve").
- User prompts carry only the minimal JSON state needed — no secrets, no unrelated tenant data.
- All extracted JSON is schema-validated before it touches state.

## Design rules

- **Business rules stay in code** — prompts never encode approval limits, duplicate windows or tax math; policy comes from the `policies` collection.
- **LLM is optional** — with no `GROQ_API_KEY`, rule-based extraction and keyword intent routing keep every workflow green (this is the mode tests and offline development use).
- **LLM is never authoritative** — verification/finance/compliance recompute everything deterministically; model output that fails Zod is discarded.
- **Failure isolation** — LLM timeouts/errors degrade gracefully: the node falls back, or the error lands in `state.errors` with `status: failed` — no silent corruption.
