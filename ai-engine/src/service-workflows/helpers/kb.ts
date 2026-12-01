/**
 * Deterministic knowledge retrieval + ticket classification for the
 * customer-support workflow. Knowledge articles are configured data; keyword
 * scoring is transparent and reproducible (no LLM required, optional LLM
 * drafting is applied downstream by the response step).
 */

export interface KnowledgeArticle {
  articleId: string;
  title: string;
  keywords: string[];
  resolution: string;
  appliesToCategories?: string[];
}

export interface KnowledgeMatch {
  articleId: string;
  title: string;
  score: number;
  matchedKeywords: string[];
}

export function parseKnowledgeBase(raw: unknown): KnowledgeArticle[] {
  if (!Array.isArray(raw)) return [];
  const out: KnowledgeArticle[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    if (typeof a.articleId !== 'string' || typeof a.title !== 'string' || typeof a.resolution !== 'string') continue;
    out.push({
      articleId: a.articleId,
      title: a.title,
      keywords: Array.isArray(a.keywords) ? a.keywords.map(String) : [],
      resolution: a.resolution,
      appliesToCategories: Array.isArray(a.appliesToCategories) ? a.appliesToCategories.map(String) : undefined,
    });
  }
  return out;
}

const TICKET_CATEGORIES = [
  { category: 'billing', patterns: [/invoice/i, /payment/i, /refund/i, /charge/i, /billing/i, /subscription/i, /receipt/i] },
  { category: 'technical', patterns: [/error/i, /bug/i, /crash/i, /not working/i, /failed/i, /timeout/i, /login/i, /access/i] },
  { category: 'service_request', patterns: [/bookkeep/i, /tax/i, /compliance/i, /insurance/i, /recruit/i, /payroll/i, /report/i, /service/i] },
  { category: 'document', patterns: [/document/i, /upload/i, /file/i, /signature/i, /pdf/i] },
  { category: 'general', patterns: [/.*/] },
] as const;

export interface TicketClassification {
  category: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  matchedPatterns: string[];
  confidence: number;
}

export function classifyTicket(subject: string, message: string): TicketClassification {
  const text = `${subject} ${message}`;
  for (const cat of TICKET_CATEGORIES) {
    const matched = cat.patterns.filter((p) => p.test(text)).map((p) => p.source ?? String(p));
    if (cat.category === 'general' || matched.length > 0) {
      const urgent = /\b(urgent|asap|immediately|critical|down|blocked)\b/i.test(text);
      const high = /\b(important|deadline|escalate|broken|cannot)\b/i.test(text);
      return {
        category: cat.category,
        priority: urgent ? 'urgent' : high ? 'high' : cat.category === 'billing' ? 'high' : 'medium',
        matchedPatterns: matched.slice(0, 6),
        confidence: cat.category === 'general' ? 0.4 : Math.min(1, 0.6 + matched.length * 0.15),
      };
    }
  }
  return { category: 'general', priority: 'medium', matchedPatterns: [], confidence: 0.4 };
}

export function matchKnowledge(
  subject: string,
  message: string,
  category: string,
  articles: KnowledgeArticle[],
): KnowledgeMatch[] {
  const text = `${subject} ${message}`.toLowerCase();
  const matches: KnowledgeMatch[] = [];
  for (const article of articles) {
    const matchedKeywords = article.keywords.filter((k) => text.includes(k.toLowerCase()));
    if (article.appliesToCategories && !article.appliesToCategories.includes(category) && matchedKeywords.length === 0) {
      continue;
    }
    const score = matchedKeywords.length / Math.max(1, article.keywords.length);
    if (matchedKeywords.length > 0 || article.appliesToCategories?.includes(category)) {
      matches.push({ articleId: article.articleId, title: article.title, score: Math.round(score * 100) / 100, matchedKeywords });
    }
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 5);
}

export interface ResolutionPlan {
  action: 'auto_resolve' | 'escalate_human' | 'provide_information';
  confidence: number;
  rationale: string;
  resolutionText: string;
  followUps: string[];
  executedActions: Array<{ action: string; detail: string; at: string }>;
}

/**
 * Deterministic resolution decision: auto-resolve ONLY when a knowledge
 * article matches with meaningful keyword support; anything ambiguous,
 * billing-critical, or low-confidence escalates to a human.
 */
export function planResolution(
  classification: TicketClassification,
  matches: KnowledgeMatch[],
  articles: KnowledgeArticle[],
  now: Date,
): ResolutionPlan {
  const best = matches[0];
  const article = best ? articles.find((a) => a.articleId === best.articleId) : undefined;

  const canAutoResolve =
    best !== undefined &&
    article !== undefined &&
    best.score >= 0.25 &&
    classification.category !== 'billing' &&
    classification.priority !== 'urgent';

  if (canAutoResolve && best && article) {
    return {
      action: 'auto_resolve',
      confidence: Math.min(0.95, 0.5 + best.score / 2),
      rationale: `Knowledge article ${article.articleId} matched keywords [${best.matchedKeywords.join(', ')}] with score ${best.score}.`,
      resolutionText: article.resolution,
      followUps: [],
      executedActions: [
        { action: 'knowledge_retrieval', detail: `Retrieved ${article.title} (${article.articleId})`, at: now.toISOString() },
        { action: 'response_sent', detail: 'Resolution response delivered to the customer thread.', at: now.toISOString() },
      ],
    };
  }

  if (classification.category === 'billing' || classification.priority === 'urgent') {
    return {
      action: 'escalate_human',
      confidence: classification.confidence,
      rationale:
        classification.priority === 'urgent'
          ? 'Ticket marked urgent by deterministic priority rules — human agent must respond.'
          : 'Billing matters require authorized human verification before any response is final.',
      resolutionText: '',
      followUps: ['Assign to support staff queue', 'Verify customer identity and billing records'],
      executedActions: [
        { action: 'escalated', detail: `Escalated to human support (category=${classification.category}, priority=${classification.priority}).`, at: now.toISOString() },
      ],
    };
  }

  return {
    action: 'provide_information',
    confidence: classification.confidence,
    rationale: best
      ? `Partial knowledge match (${best.articleId}, score ${best.score}) — providing information with human follow-up available.`
      : 'No knowledge article matched — providing acknowledgement with human follow-up available.',
    resolutionText: best && article ? article.resolution : '',
    followUps: best && article ? [] : ['Route to support staff for a personal reply'],
    executedActions: [
      { action: 'acknowledgement_sent', detail: 'Acknowledgement with reference number delivered to the customer.', at: now.toISOString() },
    ],
  };
}
