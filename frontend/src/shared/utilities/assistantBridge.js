import { answer as financeFallbackAnswer } from '../../views/intel.jsx';

/**
 * Text projection for the chatbot fallback engine. The rule-based assistant
 * in views/intel.jsx returns JSX; stringifying it directly would lose all
 * markup, so we flatten React nodes into plain text for the chat transport.
 */
export function projectNode(node) {
  return node == null || typeof node === 'boolean'
    ? ''
    : Array.isArray(node)
      ? node.map(projectNode).join(' ')
      : typeof node === 'object'
        ? projectNode(node.props?.children)
        : String(node);
}

/**
 * Builds the deterministic fallback answer function used by the chatbot when
 * the backend AI route is unavailable. The fallback runs on real tenant data
 * from the store and is always clearly labelled in the UI — it is never
 * presented as a generated AI answer.
 */
export function assistantFallback(state) {
  return (q) => projectNode(financeFallbackAnswer(q, state));
}
