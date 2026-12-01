import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../store.jsx';
import IC, { Badge, StatCard, TableWrap, Empty } from '../components.jsx';
import { MonthlyBars } from '../charts.jsx';
import { money, money0, fmtD, fmtDT, invLabel, pendingApprovals, isApproved, approvedByMonth, pendingByMonth,
  monthKeys, monthLabel, canDecide, activePolicyRules, vendorStats, exceptionsList } from '../format.js';

/* ================= EXCEPTIONS & COMPLIANCE ================= */
export function Exceptions() {
  const { state, refreshInvoices } = useStore();
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setTimeout(() => { refreshInvoices().catch(() => {}); setTick(x => x + 1); }, 600); return () => clearTimeout(t); }, []);
  const { invoices, policies } = state;
  const rules = activePolicyRules(policies);
  const items = exceptionsList(invoices, rules);
  const dup = invoices.filter(i => i.status === 'duplicate').length;
  const inv = invoices.filter(i => i.status === 'invalid').length;
  const pend = pendingApprovals(invoices).length;
  const budget = rules.monthlyBudgetRupees;
  const m = approvedByMonth(invoices), p = pendingByMonth(invoices);
  const cur = new Date().toISOString().slice(0, 7);
  const committed = (m[cur] || 0) + (p[cur] || 0);
  const activePol = policies.find(x => x.active);

  return (
    <div className="view active"><div className="view-body" data-tick={tick}>
      <div className="banner info">{IC.info}<div><b>Exception Intelligence.</b> Work this queue instead of inspecting every invoice — items come from deterministic verification, duplicate detection and policy screening, not from an LLM opinion.</div></div>
      <div className="grid g-stats section-gap">
        <StatCard icon={IC.x} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={dup} label="Duplicates detected" />
        <StatCard icon={IC.alert} icBg="var(--danger-soft)" icColor="var(--danger)" val={inv} label="Failed verification" />
        <StatCard icon={IC.clock} icBg="var(--warning-soft)" icColor="var(--warning)" val={pend} label="Awaiting approval" />
        <StatCard icon={IC.zap} icBg="var(--success-soft)" icColor="var(--success)" val={invoices.filter(isApproved).length} label="Approved cleanly" />
      </div>
      <div className="rowlist section-gap">{items.length ? items.map((x, ix) => (
        <div className="exc" key={ix}>
          <span className="ic" style={{ background: x.bg, color: x.col }}>{IC[x.ic]}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{invLabel(x.i)} — {x.prob}</b>
            <div className="d">{x.i.vendorName || '—'} · {money(x.i.grandTotal)} · {fmtD(x.i.invoiceDate)}</div>
            <div className="d">{x.d}</div>
          </div>
          <div className="act"><Badge st={x.i.status} /><button className="btn sm primary" onClick={() => navigate('/app/invoices/' + x.i.id)}>{x.rec} →</button></div>
        </div>
      )) : <Empty>No exceptions — every invoice is clean. 🎉</Empty>}</div>
      <div className="card section-gap"><div className="card-h"><h2>Active policy screening</h2>
        <span className="right"><span className="badge b-neutral">{(activePol || {}).name || 'default'} · v{(activePol || { version: '—' }).version}</span></span></div>
        <div className="card-b reasons">
          <span>{IC.check} Approval threshold: <b>{money0(rules.approvalThresholdRupees)}</b> — invoices above it pause at Human Approval.</span>
          <span>{IC.check} Duplicate window: <b>{rules.duplicateWindowDays} days</b> (vendor + invoice number + checksum).</span>
          <span>{IC.check} Required fields: <b>{(rules.requiredFields || []).join(', ') || '—'}</b>.</span>
          <span>{IC.check} Blocked vendors: <b>{(rules.blockedVendors || []).join(', ') || 'none'}</b>.</span>
          {budget && <span>{IC.check} Monthly budget: <b>{money0(budget)}</b> — {cur} committed {money0(committed)} ({Math.round(committed / budget * 100)}%).</span>}
          <span>{IC.alert} This is an operational policy check, not a legal or tax compliance certification — flagged cases require human review.</span>
        </div></div>
    </div></div>
  );
}

/* ================= APPROVAL WORKSPACE ================= */
export function Approvals() {
  const { state, actions, refreshApprovals, refreshInvoices } = useStore();
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  const [comments, setComments] = useState({});
  useEffect(() => {
    const t = setTimeout(() => { Promise.allSettled([refreshApprovals(), refreshInvoices()]).then(() => setTick(x => x + 1)); }, 600);
    return () => clearTimeout(t);
  }, []);
  const { approvals, invoices, company, user } = state;
  const role = (user && user.role) || 'viewer';
  const decider = canDecide(role);
  const pend = pendingApprovals(approvals);
  const decided = approvals.filter(a => a.status !== 'pending').sort((a, b) => (b.decidedAt || '').localeCompare(a.decidedAt || ''));
  const budget = company && company.settings && company.settings.monthlyBudgetRupees;
  const invByIdL = id => invoices.find(i => i.id === id || i._id === id);

  async function decide(apId, decision) {
    try { await actions.decideApproval(apId, decision, comments[apId] || ''); actions.toast(`<b>${decision === 'approved' ? 'Approved' : 'Rejected'}.</b> The workflow resumed and the ledger is updated.`); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }

  return (
    <div className="view active"><div className="view-body" data-tick={tick}>
      <div className="banner info">{IC.user}<div><b>Human-in-the-loop by design.</b> The Approval Agent pauses the workflow and assigns requests to an authorized role — agents can neither approve their own requests nor bypass policy.{decider ? '' : ' Your current role cannot record decisions.'}</div></div>
      <div className="card section-gap"><div className="card-h"><h2>Pending requests</h2><span className="right">{pend.length ? <Badge st="pending_approval" /> : <Badge st="approved" />}</span></div>
        <div className="card-b rowlist">
          {pend.length ? pend.map(a => (
            <div className="ap-card" key={a.approvalId}>
              <div className="head"><div><span className="amt">{money(a.amountRupees)}</span>
                <div className="muted" style={{ fontSize: 12 }}>{a.approvalId} · {a.vendorName || '—'} · created {fmtDT(a.createdAt)}{budget ? ' · monthly budget ' + money0(budget) : ''}</div></div>
                <Badge st="pending_approval" /></div>
              <div className="why">{IC.alert} {a.reason || 'Manager approval required.'}</div>
              <div className="kv" style={{ margin: '8px 0' }}>
                <dt>Invoice</dt><dd>{a.invoiceNumber || a.invoiceId}</dd>
                <dt>Workflow</dt><dd>{a.workflowExecutionId
                  ? <button className="btn sm ghost" style={{ padding: '2px 8px' }} onClick={() => navigate('/app/executions/' + a.workflowExecutionId)}>{a.workflowExecutionId} →</button>
                  : '—'}</dd>
              </div>
              {decider ? (
                <>
                  <textarea rows="2" placeholder="Comment (optional)…" value={comments[a.approvalId] || ''} onChange={e => setComments({ ...comments, [a.approvalId]: e.target.value })} />
                  <div className="actions" style={{ marginTop: 10 }}>
                    <button className="btn success" onClick={() => decide(a.approvalId, 'approved')}>{IC.check} Approve</button>
                    <button className="btn danger" onClick={() => decide(a.approvalId, 'rejected')}>{IC.x} Reject</button>
                    {a.invoiceId && invByIdL(a.invoiceId) && <button className="btn ghost sm" onClick={() => navigate('/app/invoices/' + a.invoiceId)}>Open invoice →</button>}
                  </div>
                </>
              ) : <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>Requires manager or admin role. Self-approval is blocked unless you are an admin.</p>}
            </div>
          )) : <Empty>No pending approvals — the queue is clear.</Empty>}
        </div></div>
      <div className="card section-gap"><div className="card-h"><h2>Decision history</h2></div>
        <TableWrap thead={<tr><th>Invoice</th><th className="num">Amount</th><th>Decision</th><th>Decided by</th><th>When</th><th>Comment</th></tr>}>
          {decided.length ? decided.map(a => (
            <tr key={a.approvalId}>
              <td><span className="cellmain">{a.invoiceNumber || a.invoiceId}</span><span className="cellsub" style={{ display: 'block' }}>{a.vendorName || ''}</span></td>
              <td className="num">{money(a.amountRupees)}</td>
              <td><span className={`badge ${a.status === 'approved' ? 'b-approved' : 'b-rejected'}`}>{a.status}</span></td>
              <td>{a.decidedBy || '—'}</td><td>{fmtDT(a.decidedAt)}</td>
              <td className="muted" style={{ maxWidth: 220 }}>{a.decisionComment || '—'}</td>
            </tr>
          )) : <tr><td colSpan="6"><Empty>No decisions recorded yet.</Empty></td></tr>}
        </TableWrap>
      </div>
    </div></div>
  );
}

/* ================= FINANCIAL ANALYTICS ================= */
export function Analytics() {
  const { state, actions } = useStore();
  const [compliance, setCompliance] = useState(null);
  const [complianceSrc, setComplianceSrc] = useState('GET /reports/compliance');
  const { invoices, policies, ui } = state;
  const keys = monthKeys(invoices).slice(-6);
  const m = approvedByMonth(invoices), p = pendingByMonth(invoices);
  const months = keys.map(k => ({ label: monthLabel(k), a: m[k] || 0, p: p[k] || 0 }));
  const vendors = vendorStats(invoices).filter(v => v.approved > 0);
  const maxV = Math.max(...vendors.map(v => v.approved), 1);
  const approvedTotal = invoices.filter(isApproved).reduce((s, i) => s + (i.grandTotal || 0), 0);
  const rules = activePolicyRules(policies);
  const budget = rules.monthlyBudgetRupees;
  const cur = ui.month || keys[keys.length - 1] || new Date().toISOString().slice(0, 7);
  const committed = (m[cur] || 0) + (p[cur] || 0);

  useEffect(() => {
    actions.complianceReport(ui.month)
      .then(r => { setCompliance(r); setComplianceSrc('GET /reports/compliance'); })
      .catch(() => {
        const dup = invoices.filter(i => i.status === 'duplicate').length, invd = invoices.filter(i => i.status === 'invalid').length, pd = pendingApprovals(invoices).length;
        setCompliance({ invoiceCount: invoices.length, duplicates: dup, invalid: invd, pendingApprovals: pd, approved: invoices.filter(isApproved).length,
          warnings: [...(dup ? [dup + ' duplicate invoice(s) detected'] : []), ...(invd ? [invd + ' invalid invoice(s) need review'] : []), ...(pd ? [pd + ' invoice(s) awaiting manager approval'] : [])],
          note: 'Computed from the local ledger (report endpoint unavailable).' });
        setComplianceSrc('computed from ledger');
      });
  }, [ui.month, invoices.length]);

  return (
    <div className="view active"><div className="view-body">
      <div className="toolbar" style={{ border: '1px solid var(--border)', borderRadius: 12, marginBottom: 14 }}>
        <b style={{ fontSize: 13 }}>Month</b>
        <select value={cur} aria-label="Select month" onChange={e => actions.setUi({ month: e.target.value || null })}>
          {keys.length ? keys.map(k => <option key={k} value={k}>{k}</option>) : <option>{cur}</option>}
        </select>
        <span className="muted" style={{ fontSize: 12 }}>committed {money0(committed)}{budget ? ' of a ' + money0(budget) + ' budget (' + Math.round(committed / budget * 100) + '%)' : ''}</span>
        <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={async () => {
          try { await actions.exportCsv(ui.month); actions.toast('<b>CSV exported</b> from the backend ledger.'); }
          catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
        }}>{IC.refresh} Export CSV</button>
      </div>
      <div className="grid g-stats">
        <StatCard icon={IC.zap} icBg="var(--success-soft)" icColor="var(--success)" val={money0(approvedTotal)} label="Approved spend (all time)" />
        <StatCard icon={IC.clock} icBg="var(--warning-soft)" icColor="var(--warning)" val={money0(p[cur] || 0)} label="Committed, pending approval" />
        <StatCard icon={IC.check} icBg="var(--primary-soft)" icColor="var(--primary)" val={budget ? Math.round(committed / budget * 100) + '%' : '—'} label={'Budget used' + (budget ? '' : ' (not configured)')}
          trend={budget ? [committed <= budget ? 'within budget' : 'over budget', committed <= budget ? 'up' : 'warn'] : null} />
        <StatCard icon={IC.file} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={invoices.length} label="Invoices in ledger" />
      </div>
      <div className="card section-gap"><div className="card-h"><h2>Monthly expenses</h2><span className="sub">approved vs pending</span></div>
        <div className="card-b chart-wrap"><MonthlyBars months={months} /></div></div>
      <div className="grid g-2 section-gap">
        <div className="card"><div className="card-h"><h2>Vendor spending</h2><span className="sub">approved invoices</span></div>
          <div className="card-b">{vendors.length ? vendors.map(v => (
            <div key={v.vendor} style={{ marginBottom: 12 }}>
              <div className="flex" style={{ justifyContent: 'space-between', marginBottom: 5 }}><b style={{ fontSize: 13 }}>{v.vendor}</b><span style={{ fontVariantNumeric: 'tabular-nums' }}>{money0(v.approved)} · {v.n} inv</span></div>
              <div style={{ height: 9, borderRadius: 5, background: 'var(--border)', overflow: 'hidden' }}><i style={{ display: 'block', height: '100%', width: Math.round(v.approved / maxV * 100) + '%', background: 'linear-gradient(90deg,var(--primary),var(--secondary))' }} /></div>
            </div>
          )) : <Empty>No approved spend yet.</Empty>}</div></div>
        <div className="card"><div className="card-h"><h2>Compliance posture</h2><span className="sub">{complianceSrc}</span></div>
          <div className="card-b">
            <dl className="kv" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div><dt>Approved</dt><dd style={{ fontSize: 16 }}>{compliance ? (compliance.approved ?? '—') : '…'}</dd></div>
              <div><dt>Pending approvals</dt><dd style={{ fontSize: 16 }}>{compliance ? (compliance.pendingApprovals ?? '—') : '…'}</dd></div>
              <div><dt>Duplicates</dt><dd style={{ fontSize: 16 }}>{compliance ? (compliance.duplicates ?? '—') : '…'}</dd></div>
              <div><dt>Invalid</dt><dd style={{ fontSize: 16 }}>{compliance ? (compliance.invalid ?? '—') : '…'}</dd></div>
            </dl>
            {compliance && (compliance.warnings || []).length
              ? <div className="reasons" style={{ marginTop: 10 }}>{compliance.warnings.map((w, ix) => <span key={ix}>{IC.alert}<span>{w}</span></span>)}</div>
              : <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>No warnings — the ledger is clean.</p>}
            <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>{compliance ? compliance.note : ''}</p>
          </div></div>
      </div>
    </div></div>
  );
}

/* ================= VENDOR INTELLIGENCE ================= */
export function Vendors() {
  const { state, refreshInvoices } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setTimeout(() => { refreshInvoices().catch(() => {}); setTick(x => x + 1); }, 600); return () => clearTimeout(t); }, []);
  const vs = vendorStats(state.invoices);
  return (
    <div className="view active"><div className="view-body" data-tick={tick}>
      <div className="card">
        <TableWrap thead={<tr><th>Vendor</th><th>GSTIN</th><th className="num">Invoices</th><th className="num">Approved spend</th><th className="num">Open (pending)</th><th>Flags</th></tr>}>
          {vs.map(v => (
            <tr key={v.vendor}>
              <td><span className="cellmain">{v.vendor}</span></td><td className="mono">{v.gstin || '—'}</td>
              <td className="num">{v.n}</td><td className="num"><span className="cellmain">{money0(v.approved)}</span></td>
              <td className="num">{v.open ? money0(v.open) : '—'}</td>
              <td>{v.flags.length ? <span className="badge b-duplicate">{v.flags[0]}</span> : <span className="muted">—</span>}</td>
            </tr>
          )) || null}
          {!vs.length && <tr><td colSpan="6"><Empty>No vendors yet.</Empty></td></tr>}
        </TableWrap>
      </div>
      <div className="banner info section-gap">{IC.info}<div><b>Vendor Intelligence.</b> Approved and verified invoices accumulate vendor spend (paise-exact in the engine); duplicates and invalid entries surface as flags for review. The backend keeps a persistent vendor ledger updated from workflow results.</div></div>
    </div></div>
  );
}
