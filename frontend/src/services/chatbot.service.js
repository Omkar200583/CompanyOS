import { api, getToken, getBaseUrl } from '../api.js';

/**
 * CompanyOS AI chatbot service.
 *
 * The chatbot is backed by the CompanyOS LangChain/LangGraph AI workflow,
 * reached exclusively through the backend (the AI Engine is never exposed to
 * the browser). Two transports are supported and auto-negotiated:
 *
 *  1. `POST /ai/chat/stream` — SSE streaming (preferred when available):
 *     `data: {"delta": "…"}` chunks, terminated by `data: [DONE]`.
 *  2. `POST /ai/chat` — request/response JSON:
 *     `{ message, conversationId?, context? }` → `{ reply, conversationId, sources? }`.
 *
 * When neither endpoint exists on the backend (404/501), the caller falls
 * back to the local deterministic finance engine in `views/intel.jsx`, which
 * computes answers from live tenant data. No canned "AI" strings are ever
 * presented as model output.
 */

export const CHAT_STATE_KEY = 'companyos-chat-conversation';

function endpointMissing(err) {
  return err && (err.status === 404 || err.status === 501 || /not found|no route/i.test(err.message || ''));
}

export const chatbotApi = {
  /** Non-streaming chat round-trip. */
  send: ({ message, conversationId, context }) =>
    api('/ai/chat', {
      method: 'POST',
      body: { message, conversationId: conversationId || undefined, context: context || undefined },
    }),

  /**
   * Streaming chat. `onDelta(text)` fires per token/chunk; resolves with the
   * assembled reply. Rejects with `code: 'ENDPOINT_UNAVAILABLE'` when the
   * backend does not expose the streaming route so the caller can degrade.
   */
  sendStream: async ({ message, conversationId, context, onDelta, signal }) => {
    const base = getBaseUrl();
    const headers = { 'Content-Type': 'application/json', Accept: 'text/event-stream' };
    const token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    let resp;
    try {
      resp = await fetch(base + '/ai/chat/stream', {
        method: 'POST',
        headers,
        body: JSON.stringify({ message, conversationId: conversationId || undefined, context: context || undefined }),
        signal,
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const err = new Error('Cannot reach the CompanyOS AI chat endpoint.');
      err.code = 'NETWORK';
      throw err;
    }

    if (resp.status === 404 || resp.status === 501) {
      const err = new Error('Streaming chat endpoint is not available on this backend.');
      err.code = 'ENDPOINT_UNAVAILABLE';
      throw err;
    }
    if (!resp.ok) {
      let detail = '';
      try {
        const j = await resp.json();
        detail = (j.error && (j.error.message || j.error)) || j.message || '';
      } catch {}
      const err = new Error(detail || 'AI chat failed (' + resp.status + ')');
      err.status = resp.status;
      throw err;
    }

    const reader = resp.body && resp.body.getReader ? resp.body.getReader() : null;
    if (!reader) {
      // No streaming body support — degrade to the JSON endpoint.
      const err = new Error('Streaming is not supported by this browser connection.');
      err.code = 'ENDPOINT_UNAVAILABLE';
      throw err;
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let resolvedConversationId = conversationId || null;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\n\n/);
      buffer = events.pop() || '';
      for (const evt of events) {
        for (const line of evt.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const obj = JSON.parse(payload);
            if (obj.conversationId) resolvedConversationId = obj.conversationId;
            const delta = obj.delta || obj.content || obj.text || '';
            if (delta) {
              full += delta;
              if (onDelta) onDelta(delta, full);
            }
          } catch {
            // Non-JSON keep-alive/comment line — ignore.
          }
        }
      }
    }
    return { reply: full, conversationId: resolvedConversationId };
  },

  /** Probe whether the backend exposes the AI chat routes. */
  async availability() {
    try {
      await api('/ai/chat', { method: 'POST', body: { message: '__probe__' } });
      return { streaming: false, available: true };
    } catch (e) {
      if (endpointMissing(e)) return { available: false };
      // Endpoint exists but rejected the probe payload — it is deployed.
      if (e && e.status && e.status !== 404 && e.status !== 501) return { streaming: false, available: true };
      if (e && e.code === 'NETWORK') return { available: false, network: true };
      return { available: false };
    }
  },
};

/** Role hint passed with every message so the workflow can scope its answers. */
export function roleContext(user) {
  if (!user) return { role: 'guest' };
  return {
    role: user.role || 'viewer',
    company: user.companyId || undefined,
    name: user.name || undefined,
  };
}
