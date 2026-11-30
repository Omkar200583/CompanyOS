# Compliance Agent

Graph node: `compliance` (`ai-engine/src/agents/compliance.agent.ts`, prompt: `src/prompts/compliance.prompt.ts`)

## Role

Screens each verified invoice against the company's **configured policy** and decides whether human approval is required. Policy is data (`policies` collection, versioned), not prompt text — the LLM can never change it.

## Checks (as implemented)

1. **Approval threshold** — `grandTotal > rules.approvalThresholdRupees` → `requiresApproval: true` with an explicit reason ("grand total ₹75,000.00 exceeds the ₹50,000.00 policy threshold").
2. **Blocked vendors** — vendor name on the policy's `blockedVendors` list → violation.
3. **Required documents/fields** — policy `requiredFields` missing on the invoice → violation + required action.
4. **Currency** — invoice currency must match `rules.currency` (default INR).
5. **Duplicate window** — stale duplicate evidence outside `duplicateWindowDays` is ignored (window enforced in verification).

## Output

Per-invoice `ComplianceResult` merged into `complianceResults[invoiceId]`: `compliant`, `requiresApproval`, `violations[]`, `warnings[]`, `requiredActions[]`. Also persisted on the invoice document.

## Approval routing

`graph.conditions.ts → routeAfterCompliance`: any invoice with `requiresApproval` → **`human_approval`** interrupt. The Approval Agent (via `create_approval_request`) records each request (approvalId, invoice, `amountPaise`, reason, `assignedRole: manager`) and the workflow pauses until an authorized human decides. Non-flagged invoices proceed to `reporting`.

## Boundaries

- Screens **configured** policy only — it does not certify legal or tax compliance (the final report carries this disclaimer).
- It never blocks an invoice by itself: violations feed the human decision, and only humans approve.
