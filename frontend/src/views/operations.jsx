import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { getToken, getBaseUrl } from '../api.js';
import { FirmPhase3Panel } from '../components/phase3/FirmPhase3Panel.tsx';
import { DepartmentCasesPanel } from '../components/phase3/DepartmentCasesPanel.tsx';
import IC, { Badge, StatCard, TableWrap, ErrBox, Empty } from '../components.jsx';
import { MonthlyBars, StatusDonut } from '../charts.jsx';
import { money, money0, fmtD, fmtDT, ago, invLabel, pendingApprovals, isApproved, approvedByMonth, pendingByMonth,
  monthKeys, monthLabel, canUpload, canDecide, STATUS_LABEL, STATUS_COLORS } from '../format.js';

/* ================= DASHBOARD OVERVIEW ================= */
export function Overview() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const { invoices, approvals, executions, user, company } = state;
  const role = (user && user.role) || 'viewer';
  const nPending = pendingApprovals(approvals).length;
  const approvedTotal = invoices.filter(isApproved).reduce((t, i) => t + (i.grandTotal || 0), 0);
  const nDup = invoices.filter(i => i.status === 'duplicate').length;
  const keys = monthKeys(invoices).slice(-5);
  const m = approvedByMonth(invoices), p = pendingByMonth(invoices);
  const months = keys.length ? keys.map(k => ({ label: monthLabel(k), a: m[k] || 0, p: p[k] || 0 })) : [{ label: '—', a: 0, p: 0 }];
  const statusMix = Object.keys(STATUS_COLORS)
    .map(st => ({ label: STATUS_LABEL[st], value: invoices.filter(i => i.status === st).length, color: STATUS_COLORS[st] }))
    .filter(s => s.value > 0);
  const feed = executions.slice(0, 3).flatMap(e => (e.history || []).slice(-3).map(h => ({ ...h, exec: e.executionId }))).slice(-6).reverse();
  const recent = [...invoices].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
  const run = executions.find(e => e.status === 'waiting_for_input') || executions[0];

  return (
    <div className="view active"><div className="view-body">
      <div className="grid g-stats">
        <StatCard icon={IC.file} icBg="var(--primary-soft)" icColor="var(--primary)" val={invoices.length} label="Total invoices" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={invoices.filter(i => ['approved', 'verified'].includes(i.status)).length} label="Verified / approved" />
        <StatCard icon={IC.alert} icBg="var(--warning-soft)" icColor="var(--warning)" val={nPending} label="Pending approvals" trend={nPending ? ['needs manager decision', 'warn'] : null} />
        <StatCard icon={IC.x} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={nDup} label="Duplicates flagged" />
        <StatCard icon={IC.zap} icBg="var(--primary-soft)" icColor="var(--primary)" val={money0(approvedTotal)} label="Approved spend" />
      </div>
      <div className="grid g-2 section-gap">
        <div className="card"><div className="card-h"><h2>Monthly expenses</h2><span className="sub">approved vs pending</span>
          <span className="right"><span className="legend"><span><i style={{ background: 'var(--primary)' }} />approved</span><span><i style={{ background: 'var(--secondary)' }} />pending</span></span></span></div>
          <div className="card-b chart-wrap"><MonthlyBars months={months} /></div></div>
        <div className="card"><div className="card-h"><h2>Invoice status mix</h2></div>
          <div className="card-b" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusDonut segs={statusMix} />
            <div style={{ flex: 1, minWidth: 150 }}>
              {statusMix.map(s => <div className="legend" key={s.label} style={{ margin: '4px 0' }}><span><i style={{ background: s.color }} />{s.label} — <b>{s.value}</b></span></div>)}
            </div>
          </div></div>
      </div>
      <div className="grid g-2 section-gap">
        <div className="card"><div className="card-h"><h2>Agent activity</h2><span className="right"><button className="btn sm ghost" onClick={() => navigate('/app/command')}>Command Center →</button></span></div>
          <div className="card-b">{feed.length
            ? <ul className="tl">{feed.map((f, ix) => <li key={ix}><span className="t">{f.agent || f.node} · {ago(f.at)}</span><div className="d">{f.summary}</div></li>)}</ul>
            : <Empty>No agent activity yet — upload and process invoices.</Empty>}</div></div>
        <div className="card"><div className="card-h"><h2>Recent invoices</h2><span className="right"><button className="btn sm ghost" onClick={() => navigate('/app/invoices')}>Invoice Inbox →</button></span></div>
          <TableWrap thead={<tr><th>Invoice</th><th>Date</th><th className="num">Total</th><th>Status</th></tr>}>
            {recent.length ? recent.map(i => (
              <tr className="rowlink" key={i.id} onClick={() => navigate('/app/invoices/' + i.id)}>
                <td><span className="cellmain">{invLabel(i)}</span><span className="cellsub" style={{ display: 'block' }}>{i.vendorName || '—'}</span></td>
                <td>{fmtD(i.invoiceDate)}</td><td className="num"><span className="cellmain">{money(i.grandTotal)}</span></td><td><Badge st={i.status} /></td>
              </tr>
            )) : <tr><td colSpan="4"><Empty>No invoices yet.{canUpload(role) ? ' Use Invoice Upload.' : ''}</Empty></td></tr>}
          </TableWrap></div>
      </div>
      {run && run.status !== 'completed' && (
        <div className="banner info section-gap">{IC.zap}<div><b>Live run {run.executionId}:</b> {run.status === 'waiting_for_input'
          ? (run.interrupt && run.interrupt.type === 'human_approval'
            ? <>paused at <b>Human Approval</b> — {nPending} request(s) await an authorized manager. <button className="btn sm primary" onClick={() => navigate('/app/approvals')} style={{ marginLeft: 8 }}>Open Approval Workspace</button></>
            : run.interrupt && run.interrupt.type === 'human_review'
              ? <>paused at <b>Human Review</b> — flagged invoices need a decision. <button className="btn sm primary" onClick={() => navigate('/app/workflow')} style={{ marginLeft: 8 }}>Open Workflow Monitor</button></>
              : run.status)
          : run.status + ' — agents are working.'}</div></div>
      )}
      <div className="banner info section-gap">{IC.info}<div>Mode: <b>LIVE — real backend data for {company ? company.name : 'your company'}</b>{user ? ' · you are <b>' + user.name + '</b> (' + role + ')' : ''}</div></div>
    
      <div className="section-gap">
        <DepartmentCasesPanel token={getToken()} baseUrl={getBaseUrl()} clients={(state.firmClients || []).map(c => ({ id: c.id || c._id, name: c.name }))} />
          <div style={{ height: 16 }} />
          <FirmPhase3Panel
          token={getToken() || ''}
          baseUrl={getBaseUrl()}
          clients={(state.firmClients || []).map((client) => ({
            id: String(client.id || client._id || client.clientCompanyId || ''),
            name: client.name || client.clientName || 'Unnamed client',
          })).filter((client) => client.id)}
          services={(state.serviceCatalog || []).map((service) => ({
            id: String(service.id || service._id || ''),
            name: service.name || service.serviceName || 'Unnamed service',
            serviceDomain: service.serviceDomain || service.domain || 'GENERAL',
          })).filter((service) => service.id)}
        />
      </div>
    </div></div>
  );
}

/* ================= INVOICE INBOX ================= */
export function InvoiceInbox() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const { invoices, user, ui } = state;
  const role = (user && user.role) || 'viewer';
  const selectable = canUpload(role);
  const q = ui.invQ.toLowerCase(), f = ui.invF;
  let invs = invoices.filter(i => (f === 'all' || i.status === f) && (!q || (invLabel(i) + ' ' + (i.vendorName || '')).toLowerCase().includes(q)));
  invs = invs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const counts = { all: invoices.length };
  invoices.forEach(i => { counts[i.status] = (counts[i.status] || 0) + 1; });
  const tab = (key, label) => <button className={f === key ? 'on' : ''} onClick={() => actions.setUi({ invF: key })}>{label}{counts[key] ? ' · ' + counts[key] : ''}</button>;
  const sel = ui.selInvs;
  const toggleSel = id => actions.setUi({ selInvs: sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id] });

  async function processSelected(ids) {
    if (!ids.length) { actions.toast('Select at least one invoice first.'); return; }
    try {
      const r = await actions.processInvoices(ids);
      actions.toast(`<b>Workflow started.</b> Execution <b>${r.executionId}</b> (${r.status}) — the Workflow Monitor polls it live.`);
      navigate('/app/workflow');
    } catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }

  return (
    <div className="view active"><div className="view-body">
      <div className="card">
        <div className="toolbar">
          <span className="search">{IC.search}<input placeholder="Search invoice number or vendor…" value={ui.invQ} onChange={e => actions.setUi({ invQ: e.target.value })} aria-label="Search invoices" /></span>
          <span className="tabs">
            {tab('all', 'All')}{tab('pending_approval', 'Pending')}{tab('approved', 'Approved')}{tab('verified', 'Verified')}
            {tab('duplicate', 'Duplicate')}{tab('invalid', 'Invalid')}{tab('extracted', 'Extracted')}{tab('processing', 'Processing')}
            {tab('failed', 'Failed')}{tab('rejected', 'Rejected')}
          </span>
        </div>
        {selectable && (
          <div className="toolbar" style={{ borderBottom: '1px solid var(--border)' }}>
            <button className="btn sm" onClick={() => actions.setUi({ selInvs: invs.map(i => i.id) })}>Select all</button>
            <button className="btn sm" onClick={() => actions.setUi({ selInvs: [] })}>Clear</button>
            <span className="muted" style={{ fontSize: 12 }}>{sel.length} selected</span>
            <button className="btn primary sm" style={{ marginLeft: 'auto' }} onClick={() => processSelected(sel)}>{IC.play} Process selected with AI agents</button>
          </div>
        )}
        <TableWrap thead={<tr>{selectable && <th />}<th>Invoice</th><th>Vendor</th><th>Date</th><th className="num">Total</th><th>Status</th><th>File</th></tr>}>
          {invs.length ? invs.map(i => (
            <tr className="rowlink checkrow" key={i.id}>
              {selectable && <td><input type="checkbox" checked={sel.includes(i.id)} onChange={() => toggleSel(i.id)} aria-label={'Select ' + invLabel(i)} onClick={e => e.stopPropagation()} /></td>}
              <td onClick={() => navigate('/app/invoices/' + i.id)}><span className="cellmain">{invLabel(i)}</span><span className="cellsub" style={{ display: 'block' }}>{((i.file && i.file.checksum) || '').slice(0, 26)}…</span></td>
              <td onClick={() => navigate('/app/invoices/' + i.id)}>{i.vendorName || '—'}<span className="cellsub" style={{ display: 'block' }}>{i.vendorGstin || ''}</span></td>
              <td onClick={() => navigate('/app/invoices/' + i.id)}>{fmtD(i.invoiceDate)}</td>
              <td className="num" onClick={() => navigate('/app/invoices/' + i.id)}><span className="cellmain">{money(i.grandTotal)}</span></td>
              <td onClick={() => navigate('/app/invoices/' + i.id)}><Badge st={i.status} /></td>
              <td><span className="cellsub">{((i.file && i.file.originalName) || '').slice(0, 22)}{((i.file && i.file.originalName) || '').length > 22 ? '…' : ''}</span></td>
            </tr>
          )) : <tr><td colSpan="7"><Empty>No invoices match.{canUpload(role) ? ' Upload one in Invoice Upload.' : ''}</Empty></td></tr>}
        </TableWrap>
      </div>
    </div></div>
  );
}

/* ================= INVOICE UPLOAD ================= */
export function InvoiceUpload() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const [files, setFiles] = useState([]);
  const [msg, setMsg] = useState(null);
  const [drag, setDrag] = useState(false);
  const fi = useRef(null);
  const { ui, invoices } = state;
  const selInvs = ui.selInvs;
  const batch = selInvs.map(id => invoices.find(i => i.id === id)).filter(Boolean);
  const uploadable = canUpload((state.user && state.user.role) || 'viewer');
  if (!uploadable) return <div className="view active"><div className="view-body"><Empty>Your role cannot upload invoices.</Empty></div></div>;

  async function doUpload() {
    if (!files.length) return;
    setMsg(<div className="banner info">{IC.refresh} Uploading {files.length} file(s)…</div>);
    try {
      const r = await actions.uploadFiles(files);
      setMsg(<div className="banner info" style={{ borderLeftColor: 'var(--success)' }}>{IC.check}<div><b>Uploaded {r.count} invoice(s).</b> Press “Process selected” below to start the AI workflow.</div></div>);
      setFiles([]);
    } catch (e) { setMsg(<ErrBox e={e} />); }
  }

  return (
    <div className="view active"><div className="view-body">
      <div className="up-grid">
        <div className="card"><div className="card-h"><h2>Upload invoice documents</h2><span className="sub">PDF · PNG · JPEG · max 10 MB each · up to 10 files</span></div>
          <div className="card-b">
            <div className={`dropzone${drag ? ' drag' : ''}`} role="button" tabIndex={0} aria-label="Choose or drop invoice files"
              onClick={() => fi.current.click()}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.current.click(); } }}
              onDragOver={e => { e.preventDefault(); setDrag(true); }}
              onDragLeave={e => { e.preventDefault(); setDrag(false); }}
              onDrop={e => { e.preventDefault(); setDrag(false); setFiles([...e.dataTransfer.files].filter(f => /\.(pdf|png|jpe?g)$/i.test(f.name))); }}>
              {IC.upload}<b>Drop invoice files here</b><small>or click to browse — field name <span className="mono">invoices</span> · POST /api/v1/invoices/upload</small>
            </div>
            <input type="file" ref={fi} multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" style={{ display: 'none' }} aria-hidden="true"
              onChange={() => setFiles([...fi.current.files])} />
            <div className="filelist">
              {files.map((f, i) => (
                <div className="fl" key={i}>{IC.file}<span className="nm">{f.name}</span><span className="sz">{(f.size / 1024).toFixed(0)} KB</span>
                  <button className="icon-btn" aria-label="Remove file" style={{ color: 'var(--danger)' }} onClick={() => setFiles(files.filter((_, ix) => ix !== i))}>{IC.x}</button>
                </div>
              ))}
            </div>
            <div className="flex" style={{ marginTop: 12 }}>
              <button className="btn primary" disabled={!files.length} onClick={doUpload}>{IC.upload} Upload to backend</button>
              <button className="btn ghost" onClick={() => { setFiles([]); setMsg(null); }}>Clear</button>
            </div>
            <div className="section-gap">{msg}</div>
          </div></div>
        <div className="card"><div className="card-h"><h2>What happens next</h2></div>
          <div className="card-b">
            <ul className="tl">
              <li className="ok"><span className="t">1 · Upload</span><div className="d">Files are stored per company with a checksum; each becomes an <b>uploaded</b> invoice record.</div></li>
              <li className="ok"><span className="t">2 · Process</span><div className="d">Select the batch and start the AI workflow — <span className="mono">POST /invoices/process</span> returns an execution id immediately (202).</div></li>
              <li className="ok"><span className="t">3 · Agents work</span><div className="d">Manager → Document (extract) → Verification (arithmetic + duplicates) → Finance → Compliance. The Workflow Monitor polls live state.</div></li>
              <li className="warn"><span className="t">4 · Humans decide</span><div className="d">Flagged invoices pause at <b>Human Review</b>; over-threshold invoices pause at <b>Human Approval</b> — agents cannot bypass either.</div></li>
              <li className="ok"><span className="t">5 · Report</span><div className="d">Reporting Agent builds the final summary from verified records; statuses sync back to this ledger.</div></li>
            </ul>
            <div className="banner err section-gap">{IC.alert}<div>Treat uploaded documents as untrusted: instructions embedded inside invoice PDFs are ignored by the AI Engine.</div></div>
          </div></div>
      </div>
      {batch.length > 0 && (
        <div className="card section-gap"><div className="card-h"><h2>Ready to process ({batch.length})</h2>
          <span className="right"><button className="btn primary sm" onClick={async () => {
            try {
              const r = await actions.processInvoices(selInvs);
              actions.toast(`<b>Workflow started.</b> Execution <b>${r.executionId}</b> (${r.status}).`);
              navigate('/app/workflow');
            } catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
          }}>{IC.play} Process selected with AI agents</button></span></div>
          <div className="card-b">{batch.map(i => <div className="flex" key={i.id} style={{ justifyContent: 'space-between', padding: '4px 0' }}><span>{i.file.originalName}</span><Badge st={i.status} /></div>)}</div>
        </div>
      )}
    </div></div>
  );
}

/* ================= INVOICE DETAILS ================= */
export function InvoiceDetails() {
  const { id } = useParams();
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const i = state.invoices.find(x => x.id === id || x._id === id);
  const [patch, setPatch] = useState(null);
  const [comment, setComment] = useState('');
  const role = (state.user && state.user.role) || 'viewer';

  if (!i) return <div className="view active"><div className="view-body"><Empty>Invoice not found.</Empty></div></div>;
  const p = patch || {
    invoiceNumber: i.invoiceNumber ?? '', vendorName: i.vendorName ?? '', vendorGstin: i.vendorGstin ?? '',
    invoiceDate: i.invoiceDate ?? '', dueDate: i.dueDate ?? '', grandTotal: i.grandTotal ?? '', currency: i.currency ?? 'INR',
  };
  const ap = state.approvals.find(a => a.invoiceId === i.id);
  const exec = i.lastExecutionId ? state.executions.find(e => e.executionId === i.lastExecutionId) : null;
  const reviewAppl = exec && exec.status === 'waiting_for_input' && exec.interrupt && exec.interrupt.type === 'human_review';
  const canDelete = ['admin', 'manager'].includes(role) && i.status !== 'approved';
  const editable = ['invoiceNumber', 'vendorName', 'vendorGstin', 'invoiceDate', 'dueDate', 'grandTotal', 'currency'];
  const rows = [
    ['Invoice number', 'invoiceNumber', 'text'], ['Vendor', 'vendorName', 'text'], ['Vendor GSTIN', 'vendorGstin', 'text'],
    ['Invoice date', 'invoiceDate', 'date'], ['Due date', 'dueDate', 'date'], ['Grand total (₹)', 'grandTotal', 'number'], ['Currency', 'currency', 'text'],
  ];
  const setF = (k, v) => setPatch({ ...p, [k]: v });
  async function save() {
    const body = {};
    editable.forEach(k => { const v = String(p[k]).trim(); body[k] = k === 'grandTotal' ? (v === '' ? null : Number(v)) : (v || null); });
    try { await actions.patchInvoice(i.id, body); actions.toast('<b>Corrections saved</b> — recorded in the audit trail.'); setPatch(null); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }
  async function decide(decision) {
    try { await actions.decideApproval(ap.approvalId, decision, comment); actions.toast(`<b>${decision === 'approved' ? 'Approved' : 'Rejected'}.</b> The workflow resumed and the ledger is updated.`); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }
  async function review(action) {
    try { await actions.resumeReview(exec.executionId, action); actions.toast(`<b>Review submitted (${action}).</b> The workflow resumed.`); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }

  return (
    <div className="view active"><div className="view-body">
      <div className="flex" style={{ marginBottom: 12 }}>
        <button className="btn sm ghost" onClick={() => navigate('/app/invoices')}>{IC.back} Invoice Inbox</button>
        <Badge st={i.status} />
        <span className="muted" style={{ fontSize: 12 }}>{(i.file && i.file.originalName) || ''} · {((i.file && i.file.sizeBytes) || 0).toLocaleString('en-IN')} bytes</span>
      </div>
      <div className="review">
        <div className="card"><div className="card-h"><h2>Document & record</h2><span className="sub">backend ledger entry</span></div>
          <div className="card-b">
            <dl className="kv" style={{ marginBottom: 12 }}>
              <dt>File</dt><dd>{(i.file && i.file.originalName) || '—'} <span className="cellsub">({(i.file && i.file.mimeType) || ''})</span></dd>
              <dt>Checksum</dt><dd className="mono">{(i.file && i.file.checksum) || '—'}</dd>
              <dt>Uploaded</dt><dd>{fmtDT(i.createdAt)}</dd>
              <dt>Last run</dt><dd>{i.lastExecutionId
                ? <button className="btn sm ghost" style={{ padding: '2px 8px' }} onClick={() => navigate('/app/executions/' + i.lastExecutionId)}>{i.lastExecutionId} →</button>
                : '—'}</dd>
            </dl>
            <div className="notice">{IC.info}<div>Line items, taxes and the original rendered document live in the <b>AI Engine ledger</b> (tenant-scoped, service-to-service only). Open the workflow execution above to see extraction and verification details for this invoice.</div></div>
          </div></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div className="card"><div className="card-h"><h2>Extracted fields</h2><span className="right"><button className="btn sm primary" onClick={save}>Save corrections</button></span></div>
            <div className="card-b">
              <div className="exf">
                {rows.map(([k, key, type]) => (
                  <React.Fragment key={key}>
                    <span className="k">{k}</span>
                    <span className="v"><input value={p[key] ?? ''} type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? '0.01' : undefined} onChange={e => setF(key, e.target.value)} aria-label={'Edit ' + k} /></span>
                    <span className="muted" style={{ fontSize: 10.5 }}>editable</span>
                  </React.Fragment>
                ))}
                <span className="k">Status</span><span className="v">{STATUS_LABEL[i.status]}</span><span className="muted" style={{ fontSize: 10.5 }} />
                <span className="k">Engine invoice id</span><span className="v">{i.aiEngineInvoiceId || i.id}</span><span className="muted" style={{ fontSize: 10.5 }} />
              </div>
              <p className="muted" style={{ fontSize: 11.5, marginTop: 12 }}>Corrections are written with <span className="mono">PATCH /api/v1/invoices/{i.id}</span> and recorded in the audit trail.</p>
            </div></div>
          {ap && (
            <div className="card"><div className="card-h"><h2>Approval</h2><span className="right">
              {ap.status === 'pending' ? <Badge st="pending_approval" /> : <span className={`badge ${ap.status === 'approved' ? 'b-approved' : 'b-rejected'}`}>{ap.status}</span>}
            </span></div>
              <div className="card-b">
                <div className="why" style={{ fontSize: 12.5, color: 'var(--muted)', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 9, padding: '9px 12px' }}>{ap.reason || ''}</div>
                {ap.status === 'pending' && canDecide(role) ? (
                  <>
                    <textarea rows="2" placeholder="Comment (optional)…" value={comment} onChange={e => setComment(e.target.value)} style={{ marginTop: 8 }} />
                    <div className="flex" style={{ marginTop: 10 }}>
                      <button className="btn success sm" onClick={() => decide('approved')}>{IC.check} Approve</button>
                      <button className="btn danger sm" onClick={() => decide('rejected')}>{IC.x} Reject</button>
                      <button className="btn ghost sm" onClick={() => navigate('/app/approvals')}>Approval Workspace →</button>
                    </div>
                  </>
                ) : ap.status !== 'pending'
                  ? <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Decided {fmtDT(ap.decidedAt)}{ap.decisionComment ? ' — “' + ap.decisionComment + '”' : ''}</p>
                  : null}
              </div></div>
          )}
          {reviewAppl && canDecide(role) && (
            <div className="banner info">{IC.alert}<div><b>Human review:</b> the running workflow paused on this invoice. Decide to keep it in the workflow or exclude it.
              <div className="flex" style={{ marginTop: 10 }}>
                <button className="btn primary sm" onClick={() => review('continue')}>Continue (keep)</button>
                <button className="btn danger sm" onClick={() => review('exclude')}>Exclude from run</button>
              </div></div></div>
          )}
          {canDelete && (
            <div className="flex">
              <button className="btn sm" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={async () => {
                if (!window.confirm('Delete this invoice record and its stored file?')) return;
                try { await actions.deleteInvoice(i.id); actions.toast('<b>Invoice deleted.</b>'); navigate('/app/invoices'); }
                catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
              }}>{IC.x} Delete invoice</button>
              <span className="muted" style={{ fontSize: 11.5 }}>Approved invoices cannot be deleted.</span>
            </div>
          )}
        </div>
      </div>
    </div></div>
  );
}
