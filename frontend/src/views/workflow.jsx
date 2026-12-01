import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store.jsx';
import IC, { Badge, ExecBadge, TableWrap, ErrBox, Empty } from '../components.jsx';
import { money, fmtDT, ago, jpretty, invLabel, invById, pendingApprovals, canUpload, canDecide, PIPELINE, PIPELINE_DESC, mapOutcome } from '../format.js';

/* ================= WORKFLOW MONITOR ================= */
export function WorkflowMonitor() {
  const { state, actions, refreshExecutions } = useStore();
  const navigate = useNavigate();
  const [syncing, setSyncing] = useState(false);
  const { executions, invoices, user } = state;
  const role = (user && user.role) || 'viewer';
  const active = executions.find(e => ['waiting_for_input', 'running', 'queued'].includes(e.status)) || null;

  async function sync() {
    setSyncing(true);
    await refreshExecutions();
    setSyncing(false);
    actions.toast('<b>Executions synced</b> from the AI Engine.');
  }
  async function review(execId, action) {
    try { await actions.resumeReview(execId, action); actions.toast(`<b>Review submitted (${action}).</b> The workflow resumed.`); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }

  return (
    <div className="view active"><div className="view-body">
      {active && <PipelineCard e={active} onReview={review} />}
      <div className="card section-gap"><div className="card-h"><h2>Agent executions</h2><span className="sub">newest first · synced with the AI Engine</span>
        <span className="right">
          <button className="btn sm" disabled={syncing} onClick={sync}>{IC.refresh} Sync now</button>
          {canUpload(role) && <button className="btn sm primary" onClick={() => navigate('/app/upload')}>{IC.upload} New run</button>}
        </span></div>
        <TableWrap thead={<tr><th>Execution</th><th>Status</th><th>Invoices</th><th>Interrupt</th><th>Updated</th></tr>}>
          {executions.length ? executions.map(e => (
            <tr className="rowlink" key={e.executionId} onClick={() => navigate('/app/executions/' + e.executionId)}>
              <td><span className="cellmain mono">{e.executionId}</span><span className="cellsub" style={{ display: 'block' }}>{e.workflowType || 'invoice_processing'}</span></td>
              <td><ExecBadge st={e.status} /></td>
              <td>{(e.invoiceIds || []).length || '—'}</td>
              <td>{e.interrupt ? <span className="tag v">{e.interrupt.type}</span> : <span className="muted">—</span>}</td>
              <td>{ago(e.updatedAt || e.createdAt)}</td>
            </tr>
          )) : <tr><td colSpan="5"><Empty>No executions yet — upload invoices and start a processing run.</Empty></td></tr>}
        </TableWrap></div>
      <div className="banner info section-gap">{IC.info}<div>The graph runs <span className="mono">manager → document → verification → (human review) → finance → compliance → (human approval) → reporting</span> with LangGraph.js checkpointing and interrupts. Live mode polls the execution state every few seconds while it is active.</div></div>
    </div></div>
  );
}

function PipelineCard({ e, onReview }) {
  const { state } = useStore();
  const navigate = useNavigate();
  const done = new Set((e.history || []).map(h => h.node));
  const steps = PIPELINE.map((n, i) => {
    const state2 = done.has(n) ? (['human_review', 'human_approval'].includes(n) && e.status === 'waiting_for_input' && (e.interrupt || {}).type === (n === 'human_review' ? 'human_review' : 'human_approval') ? 'active' : 'done')
      : ['queued', 'running'].includes(e.status) && i === done.size ? 'active' : 'pending';
    const step = (e.history || []).slice().reverse().find(h => h.node === n);
    return (
      <React.Fragment key={n}>
        <div className={`pstep ${state2}`}>
          <div className="ph">{PIPELINE_DESC[n]}</div>
          <div className="pd">{step ? step.summary.slice(0, 90) : state2 === 'active' ? 'In progress…' : ''}</div>
        </div>
        {i < PIPELINE.length - 1 && <span className="parrow" aria-hidden="true">→</span>}
      </React.Fragment>
    );
  });
  return (
    <div className="card"><div className="card-h"><h2>Current run — {e.executionId}</h2><span className="right"><ExecBadge st={e.status} /></span></div>
      <div className="card-b">
        <div className="pipe">{steps}</div>
        {e.interrupt && <InterruptPanel e={e} onReview={onReview} />}
      </div></div>
  );
}

function InterruptPanel({ e, onReview }) {
  const { state } = useStore();
  const navigate = useNavigate();
  const it = e.interrupt || {};
  const role = (state.user && state.user.role) || 'viewer';
  if (it.type === 'human_review') {
    const flags = it.flaggedInvoices || [];
    return (
      <div className="notice" style={{ marginTop: 14 }}>{IC.alert}<div style={{ flex: 1 }}><b>Human review required — {it.message || ''}</b>
        <div className="rowlist" style={{ marginTop: 8 }}>
          {flags.length ? flags.map(f => (
            <div className="flag-inv" key={f.invoiceId}>{IC.alert}<div><b>{f.invoiceNumber || f.invoiceId}</b> — {f.vendorName || ''} {money(f.grandTotal)}<br />{(f.reasons || []).join(' · ')}</div></div>
          )) : <span className="muted">No details returned.</span>}
        </div>
        {canDecide(role) ? (
          <div className="flex" style={{ marginTop: 10 }}>
            <button className="btn primary sm" onClick={() => onReview(e.executionId, 'continue')}>Continue (keep)</button>
            <button className="btn danger sm" onClick={() => onReview(e.executionId, 'exclude')}>Exclude from run</button>
          </div>
        ) : <p className="muted" style={{ marginTop: 8 }}>Your role cannot submit review decisions.</p>}
      </div></div>
    );
  }
  if (it.type === 'human_approval') {
    return (
      <div className="notice" style={{ marginTop: 14 }}>{IC.user}<div><b>Human approval required — {it.message || ''}</b>
        <p style={{ marginTop: 6 }}>Approval requests are mirrored in the <b>Approval Workspace</b>; decisions must be recorded through the approvals ledger (manager or admin role, no self-approval).</p>
        <div className="flex" style={{ marginTop: 10 }}><button className="btn primary sm" onClick={() => navigate('/app/approvals')}>Open Approval Workspace →</button></div>
      </div></div>
    );
  }
  return <div className="notice" style={{ marginTop: 14 }}>{IC.info}<div><b>Workflow paused:</b> {it.type || 'unknown'} {it.message || ''}</div></div>;
}

/* ================= EXECUTION DETAIL ================= */
export function ExecutionDetail() {
  const { id } = useParams();
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [exec, setExec] = useState(state.executions.find(x => x.executionId === id) || null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    let live = true;
    actions.loadExecution(id)
      .then(e => { if (live) setExec(e); })
      .catch(e => { if (live) setErr(e); });
    return () => { live = false; };
  }, [id]);

  if (err) return <div className="view active"><div className="view-body"><button className="btn sm ghost" onClick={() => navigate('/app/workflow')} style={{ marginBottom: 12 }}>{IC.back} Workflow Monitor</button><ErrBox e={err} /></div></div>;
  if (!exec) return <div className="view active"><div className="view-body"><button className="btn sm ghost" onClick={() => navigate('/app/workflow')} style={{ marginBottom: 12 }}>{IC.back} Workflow Monitor</button><div className="skeleton" style={{ width: '60%' }} /><div className="skeleton section-gap" style={{ width: '90%' }} /><div className="skeleton section-gap" style={{ width: '80%' }} /></div></div>;

  const result = exec.result || null;
  const reportRows = (result && result.report && result.report.data && result.report.data.invoices) || [];
  return (
    <div className="view active"><div className="view-body">
      <button className="btn sm ghost" onClick={() => navigate('/app/workflow')} style={{ marginBottom: 12 }}>{IC.back} Workflow Monitor</button>
      <div className="card"><div className="card-h"><h2 className="mono">{exec.executionId}</h2>
        <span className="right"><ExecBadge st={exec.status} /> <span className="badge b-neutral">{exec.workflowType || 'invoice_processing'}</span></span></div>
        <div className="card-b"><dl className="kv fourcol">
          <dt>Submitted</dt><dd>{fmtDT(exec.createdAt)}</dd><dt>Updated</dt><dd>{fmtDT(exec.updatedAt)}</dd>
          <dt>Invoices</dt><dd>{(exec.invoiceIds || []).map(x => { const iv = invById(state.invoices, x); return iv ? invLabel(iv) : x; }).join(', ') || '—'}</dd>
          <dt>Submitted by</dt><dd>{exec.submittedBy || '—'}</dd></dl></div></div>
      {exec.interrupt && <InterruptPanel e={exec} onReview={async (execId, action) => {
        try { await actions.resumeReview(execId, action); actions.toast(`<b>Review submitted (${action}).</b> The workflow resumed.`); setExec(await actions.loadExecution(id)); }
        catch (e2) { actions.toast(`<b>${e2.code}:</b> ${e2.message}`); }
      }} />}
      <div className="card section-gap"><div className="card-h"><h2>Agent execution timeline</h2><span className="sub">{(exec.history || []).length} steps</span></div>
        <div className="card-b">{(exec.history || []).length ? (exec.history || []).map((h, ix) => (
          <div className="execstep" key={ix}>
            <span className="nd">{h.node}</span>
            <span className="ag">{h.agent || ''} · {fmtDT(h.at)}</span>
            <span className="sm">{h.summary}</span>
            {(h.toolsUsed || []).length > 0 && <span className="tl-tags">{h.toolsUsed.map(t => <span className="tag" key={t}>{t}</span>)}</span>}
          </div>
        )) : <Empty>No steps recorded yet.</Empty>}</div></div>
      {result && (
        <div className="grid g-2 section-gap">
          <div className="card"><div className="card-h"><h2>Workflow result</h2><span className="sub">from verified records</span></div>
            <div className="card-b">{reportRows.length
              ? <TableWrap thead={<tr><th>Invoice</th><th>Vendor</th><th className="num">Total</th><th>Outcome</th></tr>}>
                  {reportRows.map((r, ix) => <tr key={ix}><td>{r.invoiceNumber || r.invoiceId}</td><td>{r.vendorName || '—'}</td><td className="num">{money(r.grandTotal)}</td><td><Badge st={mapOutcome(r.status)} /></td></tr>)}
                </TableWrap>
              : <pre className="jsonpanel">{jpretty(result)}</pre>}</div></div>
          <div className="card"><div className="card-h"><h2>Raw result</h2><span className="sub">as returned by the AI Engine</span></div>
            <div className="card-b"><pre className="jsonpanel">{jpretty(result)}</pre></div></div>
        </div>
      )}
      {exec.error && <div className="card section-gap"><div className="card-h"><h2 style={{ color: 'var(--danger)' }}>Error</h2></div><div className="card-b"><pre className="jsonpanel">{jpretty(exec.error)}</pre></div></div>}
    </div></div>
  );
}
