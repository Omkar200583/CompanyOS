# Tool Development Guide

How tools are built in this repo (follow the same pattern when adding a new one).

## Standard shape (LangChain `tool()` + Zod)

```ts
import { tool } from '@langchain/core/tools';
import { z } from 'zod';

export const myTool = tool(
  async ({ companyId, invoiceId }) => {
    try {
      const invoice = await InvoiceModel.findOne({ _id: toObjectId(invoiceId), companyId });
      if (!invoice) throw new NotFoundError(`Invoice ${invoiceId} not found`);
      return { /* structured JSON only */ };
    } catch (error) {
      // log + rethrow as a typed error; the node records it in state.errors
      throw error;
    }
  },
  {
    name: 'my_tool',
    description: 'One clear sentence describing when an agent should call this.',
    schema: z.object({
      companyId: z.string(),        // always taken from tool context, never client input
      invoiceId: z.string(),
    }),
  },
);
```

Rules mirrored from the existing 12 tools:

1. **Unique name** in `TOOL_NAMES` (`src/tools/index.ts`) — the registry is exposed via `GET /api/v1/agents/status` and asserted by tests.
2. **Zod schema first** — validate everything; reject unknown shapes before any DB access.
3. **Company scope always** — derive `companyId` from the tool context; filter every query with it. Never accept a caller-supplied company id.
4. **Structured output** — plain JSON-serializable objects; money leaves the engine as decimal rupees (converted from paise) or explicit `*Paise` fields.
5. **Typed errors** — throw the shared `AppError` hierarchy; never swallow exceptions or return fake success.
6. **Audit where it matters** — state-changing tools write `create_audit_log` entries with actor type `agent`.
7. **No unrestricted DB access** — tools use the models through narrow, scoped queries; there is no "run any query" tool and never will be.
8. **No hardcoded data** — tools perform real operations against the tenant's collections; fixtures exist only in tests.

## Testing a new tool

Add cases to `ai-engine/tests/`: valid input, invalid input (Zod rejection), cross-tenant isolation (other company's id → not found), and error propagation. Run `npm --prefix ai-engine test` — the registry test will also catch a name mismatch.
