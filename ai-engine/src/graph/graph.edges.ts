import { START, END } from '@langchain/langgraph';

/**
 * CompanyOS workflow topology:
 *
 * START -> manager --+--> document -> verification --+--> human_review --> finance
 *                    |                               +--> finance ----------------+
 *                    +--> client_success -> reporting                             v
 *                                                                    compliance <--+
 *                                                                      |         \
 *                                                                      |          +-> human_approval -> reporting -> END
 *                                                                      +-----------> reporting ------------------^
 */

export function addWorkflowEdges(builder: any): void {
  builder.addEdge(START, 'manager');
  // Conditional edge manager -> client_success|document registered in companyos.graph.ts
  builder.addEdge('domain_specialist', 'client_success');
  builder.addEdge('client_success', 'reporting');
  builder.addEdge('document', 'verification');
  // Conditional edges (verification -> human_review|finance and
  // compliance -> human_approval|reporting) are registered in
  // companyos.graph.ts using the routers from graph.conditions.ts.
  builder.addEdge('human_review', 'finance');
  builder.addEdge('finance', 'compliance');
  builder.addEdge('human_approval', 'reporting');
  builder.addEdge('reporting', END);
}

/** Edge descriptor list for documentation / tests. */
export const WORKFLOW_EDGES = [
  { from: 'START', to: 'manager', kind: 'edge' },
  { from: 'manager', to: 'domain_specialist | client_success | document', kind: 'conditional' },
  { from: 'domain_specialist', to: 'client_success', kind: 'edge' },
  { from: 'client_success', to: 'reporting', kind: 'edge' },
  { from: 'document', to: 'verification', kind: 'edge' },
  { from: 'verification', to: 'human_review | finance', kind: 'conditional' },
  { from: 'human_review', to: 'finance', kind: 'edge' },
  { from: 'finance', to: 'compliance', kind: 'edge' },
  { from: 'compliance', to: 'human_approval | reporting', kind: 'conditional' },
  { from: 'human_approval', to: 'reporting', kind: 'edge' },
  { from: 'reporting', to: 'END', kind: 'edge' },
] as const;

