import { useCallback, useEffect, useRef, useState } from 'react';
import { chatbotApi, roleContext, CHAT_STATE_KEY } from '../services/chatbot.service.js';

/**
 * Conversation hook for the CompanyOS AI chatbot.
 *
 * Talks to the backend AI chat endpoint (LangChain/LangGraph workflow behind
 * it). Streaming is used when the backend supports it; otherwise plain JSON;
 * when the backend exposes no AI chat route at all, `backendMissing` flips
 * true and the UI labels the fallback engine honestly.
 *
 * The optional `fallbackAnswer(question)` receives the local deterministic
 * engine (tenant-data computed) so answers never become canned strings.
 */
export function useChat({ user, fallbackAnswer } = {}) {
  const [messages, setMessages] = useState(() => {
    try {
      const raw = localStorage.getItem(CHAT_STATE_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [backendMissing, setBackendMissing] = useState(false);
  const conversationId = useRef(
    (() => {
      try {
        const raw = localStorage.getItem(CHAT_STATE_KEY + '-id');
        return raw || null;
      } catch {
        return null;
      }
    })(),
  );
  const abortRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STATE_KEY, JSON.stringify(messages.slice(-60)));
    } catch {}
  }, [messages]);

  const appendMessage = useCallback((msg) => {
    setMessages((prev) => [...prev, { id: 'm' + Date.now() + Math.random().toString(36).slice(2, 7), ...msg }]);
  }, []);

  const updateLastBotMessage = useCallback((text) => {
    setMessages((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i--) {
        if (next[i].role === 'bot') {
          next[i] = { ...next[i], text };
          break;
        }
      }
      return next;
    });
  }, []);

  const send = useCallback(
    async (text) => {
      const question = String(text || '').trim();
      if (!question || typing) return;
      setError('');
      appendMessage({ role: 'user', text: question, at: new Date().toISOString() });
      setTyping(true);

      const ctx = roleContext(user);
      let handled = false;

      // 1) Preferred: streaming endpoint.
      try {
        const controller = new AbortController();
        abortRef.current = controller;
        setStreaming(true);
        appendMessage({ role: 'bot', text: '', at: new Date().toISOString(), streaming: true });
        const res = await chatbotApi.sendStream({
          message: question,
          conversationId: conversationId.current,
          context: ctx,
          onDelta: (_delta, full) => updateLastBotMessage(full),
          signal: controller.signal,
        });
        if (res.conversationId) conversationId.current = res.conversationId;
        updateLastBotMessage(res.reply || '(empty response)');
        setMessages((prev) =>
          prev.map((m, i) => (i === prev.length - 1 && m.role === 'bot' ? { ...m, streaming: false } : m)),
        );
        handled = true;
      } catch (e) {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          return last && last.role === 'bot' && last.streaming ? prev.slice(0, -1) : prev;
        });
        if (e && e.code === 'ENDPOINT_UNAVAILABLE') {
          // fall through to JSON transport
        } else if (e && e.name === 'AbortError') {
          handled = true; // user cancelled
        } else if (e && e.code !== 'NETWORK') {
          // A real backend error (auth, rate limit…) — surface it, no fake reply.
          setError(e.message || 'AI chat request failed');
          setTyping(false);
          return;
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }

      // 2) JSON transport.
      if (!handled) {
        try {
          const res = await chatbotApi.send({
            message: question,
            conversationId: conversationId.current,
            context: ctx,
          });
          if (res.conversationId) conversationId.current = res.conversationId;
          appendMessage({ role: 'bot', text: res.reply || '(empty response)', at: new Date().toISOString() });
          handled = true;
          setBackendMissing(false);
        } catch (e) {
          if (e && (e.status === 404 || e.status === 501 || /not found/i.test(e.message || ''))) {
            setBackendMissing(true);
          } else {
            setError(e.message || 'AI chat request failed');
            setTyping(false);
            return;
          }
        }
      }

      // 3) Deterministic tenant-data fallback (clearly labelled in the UI).
      if (!handled && fallbackAnswer) {
        const answer = await fallbackAnswer(question);
        appendMessage({ role: 'bot', text: answer, at: new Date().toISOString(), fallback: true });
      }
      setTyping(false);
    },
    [appendMessage, fallbackAnswer, typing, updateLastBotMessage, user],
  );

  const newConversation = useCallback(() => {
    conversationId.current = null;
    try {
      localStorage.removeItem(CHAT_STATE_KEY + '-id');
    } catch {}
    setMessages([]);
    setError('');
  }, []);

  const clearConversation = useCallback(() => {
    setMessages([]);
    setError('');
  }, []);

  const stop = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
  }, []);

  return { messages, typing, error, streaming, backendMissing, send, newConversation, clearConversation, stop };
}
