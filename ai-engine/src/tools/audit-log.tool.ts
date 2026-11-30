import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { toolError } from './context.js';
import { appendAudit } from '../services/invoice.service.js';

/**
 * create_audit_log: append a hash-chained audit entry for an important
 * execution. Every audit write is itself tenant-scoped.
 */
export function createAuditLogTool(ctx: ToolContext) {
  return tool(
    async (input) => {
      try {
        const entry = await appendAudit(ctx.companyId, {
          actorType: 'tool',
          actorId: ctx.userId,
          agent: input.agent ?? null,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          executionId: ctx.executionId,
          metadata: input.metadata ?? {},
        });
        return {
          ok: true as const,
          data: {
            auditLogId: String(entry._id),
            action: entry.action,
            hash: entry.hash,
            previousHash: entry.previousHash,
            createdAt: entry.createdAt?.toISOString() ?? null,
          },
        };
      } catch (error) {
        return toolError('create_audit_log', error);
      }
    },
    {
      name: 'create_audit_log',
      description: 'Record an immutable, hash-chained audit log entry for an important action taken by an agent or tool.',
      schema: z.object({
        action: z.string().min(1).max(120).describe('Machine-readable action, e.g. invoice.verified'),
        resourceType: z.string().min(1).max(60).describe('Resource type, e.g. invoice, approval, report'),
        resourceId: z.string().max(120).optional().describe('Resource id if applicable'),
        agent: z.string().max(60).optional().describe('Agent that performed the action'),
        metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().describe('Additional structured metadata (string values only)'),
      }),
    },
  );
}
