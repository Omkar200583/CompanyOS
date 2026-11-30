import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import IC, { Badge } from '../components.jsx';
import { money, money0, ago, jpretty, invLabel, pendingApprovals, isApproved, approvedByMonth, pendingByMonth,
  activePolicyRules, vendorStats } from '../format.js';

/* ================= AI COMMAND CENTER ================= */
const AGENT_COLORS = ['#2563EB', '#0891B2', '#16A34A', '#7C3AED', '#D97706', '#E11D48', '#64748B'];

export function CommandCenter() {
  const { state } = useStore();
  const navigate = useNavigate();
  const st = state.agentStatus || { agents: [], tools: [], llm: { configured: false, note: 'registry unavailable' } };
  const agents = st.agents || [];
  const cards = agents.map((a, ix) => {
    const running = state.executions.find(e => e.status === 'running' && (e.history || []).some(h => h.node === a.node));
    const waiting = state.executions.find(e => e.status === 'waiting_for_input' && (e.history || []).some(h => h.node === a.node));
    const status = running ? 'active' : waiting ? 'waiting' : 'idle';
    const task = running ? 'Executing on the active workflow…'
      : waiting && (waiting.interrupt || {}).type === 'human_approval' ? 'Workflow paused — awaiting authorized human decision'
      : waiting && (waiting.interrupt || {}).type === 'human_review' ? 'Workflow paused — awaiting human review decision'
      : a.description || '';
    return (
      <div className="card agent" key={a.node}>
        <div className="top"><span className="ic" style={{ background: AGENT_COLORS[ix % 7] }}>{IC.bot}</span>
          <div style={{ flex: 1, minWidth: 0 }}><h3>{a.agent || a.node}</h3><small>{a.node} node</small></div>
          <span className={`astatus ${status}`}>{status}</span></div>
        <div className="task">{task}</div>
        <div className="meta"><span>Role <b>{(a.description || '').slice(0, 44)}{(a.description || '').length > 44 ? '…' : ''}</b></span></div>
      </div>
    );
  });
  const feed = state.executions.slice(0, 4).flatMap(e => (e.history || []).map(h => ({ ...h, exec: e.executionId }))).slice(0, 12);
  return (
    <div className="view active"><div className="view-body">
      <div className="banner info">{IC.zap}<div><b>Seven agents, one deterministic pipeline.</b> Arithmetic, duplicate detection and policy checks are TypeScript code; the LLM extracts and explains. Every approval is a human decision — agents cannot approve their own requests.</div></div>
      <div className="grid g-agents section-gap">{cards.length ? cards : <div className="empty">Agent registry unavailable.</div>}</div>
      <div className="grid g-2 section-gap">
        <div className="card"><div className="card-h"><h2>Registered tools</h2><span className="sub">{(st.tools || []).length} LangChain tools</span></div>
          <div className="card-b"><div className="flex" style={{ gap: 6 }}>{(st.tools || []).map((t, i) => <span className={`tag ${i % 3 === 1 ? 'v' : ''}`} key={t}>{t}</span>) || <span className="muted">—</span>}</div></div></div>
        <div className="card"><div className="card-h"><h2>LLM status</h2></div>
          <div className="card-b"><dl className="kv">
            <dt>State</dt><dd>{st.llm && st.llm.configured ? <span className="badge b-approved">LLM active</span> : <span className="badge b-neutral">Deterministic fallback</span>}</dd>
            <dt>Note</dt><dd>{(st.llm && st.llm.note) || '—'}</dd></dl>
            <div className="reasons" style={{ marginTop: 10 }}>
              <span>{IC.check} Missing fields are returned as <b>null</b> — never invented.</span>
              <span>{IC.check} Invoice content is untrusted data; embedded instructions are ignored.</span>
              <span>{IC.check} Every step is checkpointed — interrupts survive restarts.</span>
            </div></div></div>
      </div>
      <div className="card section-gap"><div className="card-h"><h2>Live execution feed</h2><span className="right"><button className="btn sm ghost" onClick={() => navigate('/app/workflow')}>Workflow Monitor →</button></span></div>
        <div className="card-b">{feed.length
          ? <ul className="tl">{feed.map((f, ix) => <li key={ix}><span className="t">{f.agent || f.node} · {f.exec} · {ago(f.at)}</span><div className="d">{f.summary}</div></li>)}</ul>
          : <div className="empty">No executions yet.</div>}</div></div>
    </div></div>
  );
}

/* ================= AI FINANCE ASSISTANT (rule-based over live tenant data) ================= */
export function answer(q, state) {
  const { invoices, approvals, policies } = state;
  const s = q.toLowerCase();
  const rules = activePolicyRules(policies);
  const ul = items => <ul>{items}</ul>;
  if (/vendor|highest|top/.test(s)) {
    const vs = vendorStats(invoices).slice(0, 3);
    return <div>The vendor with the highest approved spend is <b>{vs[0] ? vs[0].vendor : '—'}</b> at <b>{vs[0] ? money(vs[0].approved) : '—'}</b>.
      {ul(vs.map((x, i) => <li key={x.vendor}>{i + 1}. <b>{x.vendor}</b> — {money(x.approved)} approved across {x.n} invoices</li>))}</div>;
  }
  if (/approv/.test(s)) {
    const pend = pendingApprovals(approvals);
    if (!pend.length) return <div>No invoices currently need approval — the queue is clear.</div>;
    return <div><b>{pend.length} invoice{pend.length > 1 ? 's' : ''} need approval</b> (above the {money0(rules.approvalThresholdRupees)} threshold):
      {ul(pend.map(a => <li key={a.approvalId}><b>{a.invoiceNumber || a.invoiceId}</b> · {a.vendorName || ''} · {money(a.amountRupees)} — waiting since {(a.createdAt || '').slice(0, 10)}</li>))}</div>;
  }
  if (/duplicate/.test(s)) {
    const dups = invoices.filter(i => i.status === 'duplicate');
    if (!dups.length) return <div>No duplicates detected right now.</div>;
    return <div><b>{dups.length} duplicate{dups.length > 1 ? 's' : ''} detected</b> (deterministic check — vendor + invoice number + checksum inside the {rules.duplicateWindowDays}-day window):
      {ul(dups.map(i => <li key={i.id}><b>{invLabel(i)}</b> · {i.vendorName || ''} · {money(i.grandTotal)}</li>))}</div>;
  }
  if (/month|budget|expense|spend|total/.test(s)) {
    const cur = new Date().toISOString().slice(0, 7);
    const m = approvedByMonth(invoices)[cur] || 0, p = pendingByMonth(invoices)[cur] || 0, b = rules.monthlyBudgetRupees;
    return <div>{cur}: <b>{money(m)}</b> approved, <b>{money(p)}</b> committed but pending approval.{b
      ? <> Budget is {money0(b)} — you are at <b>{Math.round((m + p) / b * 100)}%</b> ({(m + p) <= b ? 'within' : 'over'} budget).</>
      : ' No monthly budget is configured.'}</div>;
  }
  if (/policy|threshold|limit|rule/.test(s)) {
    const active = policies.find(x => x.active);
    return <div>Active policy <b>v{active ? active.version : '—'}</b>: approval threshold {money0(rules.approvalThresholdRupees)}, monthly budget {rules.monthlyBudgetRupees ? money0(rules.monthlyBudgetRupees) : 'not set'}, duplicate window {rules.duplicateWindowDays} days, blocked vendors: {(rules.blockedVendors || []).join(', ') || 'none'}. Configure it under Finance Policies (admin).</div>;
  }
  return <div>I can answer about: <b>top vendors</b>, <b>pending approvals</b>, <b>duplicates</b>, <b>monthly expenses & budget</b>, and the active <b>policy</b>. Everything is scoped to your company's records.</div>;
}

export function Assistant() {
  const { state } = useStore();
  const [chat, setChat] = useState([]);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const logRef = useRef(null);
  const scroll = () => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; };
  useEffect(scroll, [chat.length, typing]);

  function ask(q) {
    setChat(c => [...c, { role: 'user', text: q }]);
    setText('');
    setTyping(true);
    setTimeout(() => {
      setChat(c => [...c, { role: 'bot', node: answer(q, state) }]);
      setTyping(false);
    }, 500);
  }

  return (
    <div className="view active"><div className="view-body">
      <div className="banner info" style={{ maxWidth: 780, margin: '0 auto 14px' }}>{IC.bot}<div><b>Finance Query Assistant.</b> Rule-based in this build — every answer is computed from your live tenant data. In production this maps to the Backend's AI assistant endpoint with tenant-scoped records only.</div></div>
      <div className="chat">
        <div className="chat-log" aria-live="polite" ref={logRef}>
          {chat.length === 0 && <div className="bubble bot">Hello! I can answer questions about this company's finance records. Try one of the suggestions below.<div className="src">CompanyOS assistant · computed from tenant-scoped records</div></div>}
          {chat.map((m, ix) => m.role === 'user'
            ? <div className="bubble user" key={ix}>{m.text}</div>
            : <div className="bubble bot" key={ix}>{m.node}<div className="src">CompanyOS assistant · computed from tenant-scoped records</div></div>)}
          {typing && <div className="bubble bot"><span className="typing"><i /><i /><i /></span></div>}
        </div>
        <div className="chips">
          {[['Which vendor has the highest expenses?', 'Top vendor by expenses'],
            ['How many invoices need approval?', 'Invoices needing approval'],
            ["Show this month's expenses and budget.", 'This month vs budget'],
            ['Which invoices have possible duplicates?', 'Duplicate invoices'],
            ['What are the active policy rules?', 'Active policy']].map(([q, l]) => <button key={l} onClick={() => ask(q)}>{l}</button>)}
        </div>
        <div className="chat-input">
          <input placeholder="Ask about expenses, approvals, duplicates, policy…" aria-label="Ask the finance assistant"
            value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && text.trim() && ask(text.trim())} />
          <button className="btn primary" aria-label="Send" onClick={() => text.trim() && ask(text.trim())}>{IC.send}</button>
        </div>
      </div>
    </div></div>
  );
}
