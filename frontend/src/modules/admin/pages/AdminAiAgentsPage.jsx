import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { adminApi } from '../services/admin.api.js';
import { Page, Section, StatusBadge, Empty, Loading } from '../../../shared/components/ui.jsx';

/** Admin → AI Agent Management: registry, LLM mode and recent executions. */
export default function AdminAiAgentsPage() {
  const { state } = useStore();
  const [status, setStatus] = useState(state.agentStatus);
  const [err, setErr] = useState('');

  useEffect(() => {
    adminApi.agentStatus().then((r) => setStatus(r)).catch((e) => setErr(e.message || 'Agent status unavailable'));
  }, []);

  const agents = status?.agents || [];
  const executions = state.executions || [];

  return (
    <Page
      title="AI Agent Management"
      subtitle="The CompanyOS agent registry (LangChain/LangGraph workflow nodes) and LLM connectivity, monitored through the backend's live /agents/status endpoint."
      actions={<Link className="btn ghost" to="/admin/workflows">AI Command Center →</Link>}
    >
      <Section title="Agent registry" sub="live /agents/status">
        {err && <div className="err-box show">⚠ {err}</div>}
        {agents.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Agent</th><th>Node</th><th>Status</th></tr></thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.node}>
                    <td><span className="cellmain">{a.agent || a.node}</span></td>
                    <td><code>{a.node}</code></td>
                    <td><span className="badge b-approved">{a.status || 'registered'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Agent registry unavailable — the AI engine may be offline.</Empty>}
        <div className="flex" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {status?.llm?.configured
            ? <span className="badge b-approved">LLM configured — real model responses</span>
            : <span className="badge b-neutral">Deterministic fallback mode (no LLM key on the backend)</span>}
          {status?.engineReachable != null && (
            <span className={`badge ${status.engineReachable ? 'b-approved' : 'b-invalid'}`}>
              AI engine {status.engineReachable ? 'reachable' : 'unreachable'}
            </span>
          )}
        </div>
      </Section>

      <Section title="Recent agent executions" sub="live /agents/executions">
        {executions.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Execution</th><th>Status</th><th>Created</th></tr></thead>
              <tbody>
                {executions.slice(0, 12).map((e) => (
                  <tr key={e.executionId}>
                    <td><code>{e.executionId?.slice(0, 18)}…</code></td>
                    <td><StatusBadge value={e.status} /></td>
                    <td>{fmtDT(e.createdAt || e.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Loading label="Loading executions…" />}
      </Section>
    </Page>
  );
}
