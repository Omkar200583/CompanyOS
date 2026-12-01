# Approval Agent (human-in-the-loop)

Graph nodes: `human_review` + `human_approval` (`ai-engine/src/agents/approval.agent.ts`)

This agent is intentionally different from the other six: **its job is to stop the workflow and wait for a human.** It never decides anything itself.

## `human_review` node (duplicate/invalid invoices)

When the Verification Agent flags invoices, this node:

1. Builds the interrupt payload: `{ type: 'human_review', flaggedInvoices: [{invoiceId, status, reasons[], invoiceNumber, vendorName, grandTotal}] }`
2. Calls LangGraph `interrupt(payload)` — execution status becomes `waiting_for_input`, checkpointed in MongoDB
3. On resume (`{ type: 'human_review', action: 'continue' | 'exclude', reviewedBy?, comment? }`):
   - `exclude` — flagged invoice ids are marked excluded and dropped from downstream state
   - `continue` — flagged invoices stay; the workflow proceeds to `finance`
4. Writes an audit event with the reviewer's decision

## `human_approval` node (policy-gated invoices)

1. `create_approval_request` tool persists each request: `approvalId` (UUID), invoice reference, `amountPaise`, currency, reason, `assignedRole: 'manager'`
2. Interrupt payload: `{ type: 'human_approval', approvals: [{approvalId, invoiceId, invoiceNumber, vendorName, amountPaise, currency, reason, assignedRole}] }`
3. The backend mirrors these into its local `approvals` collection so REST clients see pending requests at `GET /api/v1/approvals?status=pending`
4. A manager decides via `POST /api/v1/approvals/:id/approve|reject`; the backend resumes the graph with `{ type: 'human_approval', decisions: [{approvalId, decision, decidedBy, comment}] }`
5. This node applies only decisions that match pending approvalIds, records `approvalDecisions[]` (appendOnly), updates the approval ledger (`approved/rejected`, decidedBy, decidedAt), and lets the workflow finish — approved invoices feed finance totals and reports

## Restrictions (enforced by design)

- **Never auto-approves** — the only path to `approved` is a human decision arriving through `resume`
- **Never initiates payments** — no such tool exists in the engine
- The requester cannot decide their own approval (backend-side check; `requestedBy` recorded)
- Decisions for unknown/mismatched approvalIds are ignored and audited

## State contributions

`reviewDecision` (lastWins) · `approvalDecisions` (appendOnly) · history entries recording each pause and each human action.
