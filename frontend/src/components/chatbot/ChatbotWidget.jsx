import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC from '../../components.jsx';
import { useChat } from '../../hooks/useChat.js';

/**
 * Floating CompanyOS AI assistant.
 *
 * Talks to the backend AI chat endpoint (the CompanyOS LangChain/LangGraph
 * workflow). When the backend has no AI chat route the widget falls back to
 * the deterministic tenant-data engine and says so — it never fakes model
 * output. Navigation intents in replies (e.g. "Open approvals") become links.
 */
function linkify(text, navigate) {
  if (!text) return null;
  const parts = String(text).split(/(\[[^\]]+\]\([^)]+\))/g);
  return parts.map((p, i) => {
    const m = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!m) return <React.Fragment key={i}>{p}</React.Fragment>;
    const [, label, href] = m;
    const internal = href.startsWith('/app/');
    return (
      <a
        key={i}
        href={internal ? '#' + href : href}
        target={internal ? undefined : '_blank'}
        rel={internal ? undefined : 'noreferrer'}
        onClick={(e) => {
          if (internal) {
            e.preventDefault();
            navigate(href);
          }
        }}
      >
        {label}
      </a>
    );
  });
}

const fmtTime = (iso) => {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export default function ChatbotWidget({ user, fallbackAnswer }) {
  const { messages, typing, error, streaming, backendMissing, send, newConversation, clearConversation, stop } =
    useChat({ user, fallbackAnswer });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();
  const logRef = useRef(null);

  const scroll = () => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  };
  useEffect(scroll, [messages.length, typing, open]);

  // Badge unread bot replies while the window is closed.
  useEffect(() => {
    if (!open && messages.length) setUnread((n) => n + 1);
  }, [messages.length]);
  useEffect(() => {
    if (open) setUnread(0);
  }, [open]);

  const ask = (q) => {
    if (!q.trim()) return;
    send(q.trim());
    setText('');
  };

  if (!user) return null;

  return (
    <>
      <button
        className={`chatbot-fab${open ? ' open' : ''}`}
        aria-label={open ? 'Close the CompanyOS assistant' : 'Open the CompanyOS assistant'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? IC.x : IC.bot}
      </button>

      {open && (
        <section className="chatbot-panel" aria-label="CompanyOS AI assistant">
          <header className="chatbot-head">
            <span className="ic" aria-hidden="true">{IC.bot}</span>
            <div>
              <b>CompanyOS Assistant</b>
              <small>{backendMissing ? 'local data engine · AI route offline' : 'AI workflow · live'}</small>
            </div>
            <span className="chatbot-actions">
              <button title="New conversation" aria-label="New conversation" onClick={newConversation}>
                {IC.refresh}
              </button>
              <button title="Clear conversation" aria-label="Clear conversation" onClick={clearConversation}>
                {IC.list}
              </button>
              <button title="Close" aria-label="Close assistant" onClick={() => setOpen(false)}>
                {IC.x}
              </button>
            </span>
          </header>

          <div className="chatbot-log" ref={logRef} aria-live="polite">
            {messages.length === 0 && (
              <div className="bubble bot">
                Hello {(user.name || '').split(' ')[0] || ''}! I can explain CompanyOS services, check your requests
                and payment status, and navigate you to the right screen. Try one of the suggestions below.
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`bubble ${m.role}${m.fallback ? ' fallback' : ''}`}>
                {m.role === 'bot' ? linkify(m.text, navigate) : m.text}
                <span className="ts">
                  {fmtTime(m.at)}
                  {m.fallback ? ' · computed from your workspace data' : ''}
                </span>
              </div>
            ))}
            {typing && (
              <div className="bubble bot">
                {streaming ? (
                  'thinking…'
                ) : (
                  <span className="typing" aria-label="Assistant is typing">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
              </div>
            )}
            {error && <div className="bubble bot error">{error}</div>}
          </div>

          <div className="chatbot-suggest">
            {[
              ['What services does CompanyOS offer?', 'Services'],
              ['Show my requests and their status', 'My requests'],
              ['What is my payment status?', 'Payments'],
              ['Where can I approve invoices?', 'Approvals'],
            ].map(([q, label]) => (
              <button key={label} onClick={() => ask(q)}>
                {label}
              </button>
            ))}
          </div>

          <div className="chat-input chatbot-input">
            <input
              placeholder="Ask about services, requests, payments…"
              aria-label="Ask the CompanyOS assistant"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ask(text)}
            />
            {streaming ? (
              <button className="btn" aria-label="Stop generating" onClick={stop}>
                {IC.x}
              </button>
            ) : (
              <button className="btn primary" aria-label="Send message" onClick={() => ask(text)}>
                {IC.send}
              </button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
