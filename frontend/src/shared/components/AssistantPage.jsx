import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store.jsx';
import { useChat } from '../../hooks/useChat.js';
import { assistantFallback } from '../utilities/assistantBridge.js';
import IC from '../../components.jsx';

/**
 * Full-page AI assistant shared by the five applications. Streams from the
 * CompanyOS AI backend (SSE first, JSON fallback); when the AI route is
 * offline it degrades to the clearly-labelled deterministic engine on real
 * tenant data — never fake "AI" answers.
 */
const SUGGESTIONS = {
  user: ['Which services can I buy?', 'What is the status of my requests?', 'What do I owe this month?', 'How do SLA deadlines work?'],
  admin: ['Show company spend overview', 'Which approvals are pending?', 'Any SLA breaches to handle?', 'How are the AI agents doing?'],
  employee: ['What is assigned to me?', 'Which deadlines are close?', 'What is in my sign-off queue?', 'How does the pipeline work?'],
  manager: ['How is my team performing?', 'Show SLA compliance', 'What escalations are open?', 'Summarize department workload'],
  vendor: ['What work is assigned to me?', 'Status of my invoices', 'What deliverables are due?', 'My agreement details'],
};

export default function AssistantPage({ app = 'user', title = 'CompanyOS AI Assistant' }) {
  const { state, actions } = useStore();
  const chat = useChat({ user: state.user, fallbackAnswer: assistantFallback(state) });
  const [draft, setDraft] = useState('');
  const scroller = useRef(null);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [chat.messages.length, chat.streaming]);

  async function send(text) {
    const q = (text ?? draft).trim();
    if (!q || chat.typing) return;
    setDraft('');
    try {
      await chat.send(q);
    } catch (e) {
      actions.toast(e.message || 'The assistant could not reply');
    }
  }

  const suggestions = SUGGESTIONS[app] || SUGGESTIONS.user;

  return (
    <div className="co-page" style={{ maxWidth: 860 }}>
      {chat.error && <div className="err-box show">{IC.alert} {chat.error}</div>}
      <div className="card" style={{ display: 'grid', gridTemplateRows: 'auto 1fr auto', minHeight: 520 }}>
        <div className="card-h">
          <h2>{IC.bot} {title}</h2>
          <span className="sub">
            {chat.backendMissing
              ? 'AI route offline — labelled workspace-data mode'
              : chat.streaming
                ? 'Streaming from the CompanyOS AI workflow…'
                : 'Connected to the CompanyOS AI workflow'}
          </span>
          <span className="right co-actions-row">
            <button className="btn sm ghost" onClick={chat.newConversation}>New conversation</button>
            <button className="btn sm ghost" onClick={chat.clearConversation}>Clear</button>
          </span>
        </div>

        <div className="co-assistant-log" ref={scroller}>
          {!chat.messages.length && (
            <div className="empty" style={{ padding: '30px 10px' }}>
              {IC.bot}
              <div>Ask about services, requests, payments or your work. Answers stream from the backend AI workflow;</div>
              <div className="cellsub">if that route is offline you'll see a clearly-labelled workspace-data fallback instead.</div>
            </div>
          )}
          {chat.messages.map((m, i) => (
            <div key={m.id || i} className={`co-msg ${m.role === 'user' ? 'co-msg-user' : 'co-msg-ai'}`}>
              <div className="co-msg-bubble">
                {m.fallback && (
                  <span className="badge b-neutral" title="Deterministic engine over your workspace data — the AI route is not reachable">workspace-data mode</span>
                )}
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.text || (m.streaming ? '…' : '')}</div>
                <div className="co-msg-time">{m.at ? new Date(m.at).toLocaleTimeString() : ''}</div>
              </div>
            </div>
          ))}
          {chat.typing && !chat.streaming && (
            <div className="co-msg co-msg-ai"><div className="co-msg-bubble co-typing">thinking<span>.</span><span>.</span><span>.</span></div></div>
          )}
        </div>

        <div className="co-assistant-input">
          <div className="co-suggest-row">
            {suggestions.map((s) => (
              <button key={s} className="btn sm ghost" onClick={() => send(s)}>{s}</button>
            ))}
          </div>
          <div className="flex" style={{ gap: 8 }}>
            <input
              className="co-assistant-field"
              placeholder="Ask the CompanyOS assistant…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send()}
              disabled={chat.typing}
            />
            {chat.streaming ? (
              <button className="btn danger" onClick={chat.stop}>Stop</button>
            ) : (
              <button className="btn primary" onClick={() => send()} disabled={chat.typing || !draft.trim()}>
                {IC.send} Send
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
