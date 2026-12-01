import { StateGraph } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { CompanyOSStateAnnotation } from '../state/graph.state.js';
import { graphNodes } from './graph.nodes.js';
import { addWorkflowEdges } from './graph.edges.js';
import { routeAfterManager, routeAfterVerification, routeAfterCompliance } from './graph.conditions.js';

export function buildCompanyOSGraph(checkpointer?: BaseCheckpointSaver) {
  const builder = new StateGraph(CompanyOSStateAnnotation)
    .addNode('manager', graphNodes.manager)
    .addNode('domain_specialist', graphNodes.domain_specialist)
    .addNode('client_success', graphNodes.client_success)
    .addNode('document', graphNodes.document)
    .addNode('verification', graphNodes.verification)
    .addNode('human_review', graphNodes.human_review)
    .addNode('finance', graphNodes.finance)
    .addNode('compliance', graphNodes.compliance)
    .addNode('human_approval', graphNodes.human_approval)
    .addNode('reporting', graphNodes.reporting);

  addWorkflowEdges(builder);

  builder.addConditionalEdges('manager', routeAfterManager as any, {
    domain_specialist: 'domain_specialist',
    client_success: 'client_success',
    document: 'document',
  });
  builder.addConditionalEdges('verification', routeAfterVerification as any, {
    human_review: 'human_review',
    finance: 'finance',
  });
  builder.addConditionalEdges('compliance', routeAfterCompliance as any, {
    human_approval: 'human_approval',
    reporting: 'reporting',
  });

  return builder.compile({ checkpointer });
}

