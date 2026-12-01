import React, { useState, useEffect } from 'react';
import { useStore } from '../store.jsx';
import { testHealth, getBaseUrl, setBaseUrl } from '../api.js';
import IC, { TableWrap, Empty } from '../components.jsx';
import { money0, fmtD, fmtDT, jpretty, invLabel, invById, activePolicyRules, STATUS_LABEL } from '../format.js';

/* ================= FINANCE POLICIES ================= */
export function Policies() {
  const { state, actions } = useStore();
  const role = (state.user && state.user.role) || 'viewer';
  const admin = role === 'admin';
  const active = state.policies.find(p => p.active);
  const rules = activePolicyRules(state.policies);
  const [form, setForm] = useState({
    name: (active ? active.name : 'Invoice Approval Policy') + ' (updated)',
    threshold: active ? active.rules.approvalThresholdRupees : 50000,
    budget: active && active.rules.monthlyBudgetRupees ? active.rules.monthlyBudgetRupees : '',
    dup: active ? active.rules.duplicateWindowDays : 30,
    blocked: active ? (active.rules.blockedVendors || []).join(', ') : '',
  });
  const [msg, setMsg] = useState(null);
  const [simInv, setSimInv] = useState(null);
  useEffect(() => { if (!simInv && state.invoices[0]) setSimInv(state.invoices[0].id); }, [state.invoices.length]);

  const i = invById(state.invoices, simInv);
  const sim = i ? (() => {
    const rows = [];
    const over = (i.grandTotal || 0) > rules.approvalThresholdRupees;
    rows.push([over ? 'var(--warning)' : 'var(--success)', over ? IC.x : IC.check, <>Threshold: {money0(i.grandTotal)} vs {money0(rules.approvalThresholdRupees)} → {over ? 'requires manager approval' : 'auto-processable'}</>]);
    const blocked = (rules.blockedVendors || []).some(b => (i.vendorName || '').toLowerCase().includes(b.toLowerCase()));
    rows.push([blocked ? 'var(--danger)' : 'var(--success)', blocked ? IC.x : IC.check, <>Vendor: {i.vendorName || '—'} is {blocked ? <b>blocked</b> : 'not on the blocked list'}</>]);
    const missing = ['invoiceNumber', 'vendorName', 'invoiceDate', 'grandTotal'].filter(f => ({ invoiceNumber: i.invoiceNumber, vendorName: i.vendorName, invoiceDate: i.invoiceDate, grandTotal: i.grandTotal }[f]) == null);
    rows.push([missing.length ? 'var(--danger)' : 'var(--success)', missing.length ? IC.x : IC.check, <>Required fields: {missing.length ? 'missing ' + missing.join(', ') : 'all present'}</>]);
    const dup = state.invoices.some(x => x.id !== i.id && x.vendorName === i.vendorName && x.invoiceNumber === i.invoiceNumber && x.invoiceNumber);
    rows.push([dup ? 'var(--secondary)' : 'var(--success)', dup ? IC.x : IC.check, <>Duplicate check: {dup ? 'another invoice with the same vendor + number exists' : 'no conflict inside the window'}</>]);
    return { rows, bad: over || missing.length > 0 || blocked, over, missing: missing.length > 0, blocked };
  })() : null;

  async function create() {
    const body = { name: form.name.trim(), rules: { approvalThresholdRupees: Number(form.threshold || 0), duplicateWindowDays: Number(form.dup || 30) } };
    if (String(form.budget).trim()) body.rules.monthlyBudgetRupees = Number(form.budget);
    const blocked = form.blocked.split(',').map(x => x.trim()).filter(Boolean);
    if (blocked.length) body.rules.blockedVendors = blocked;
    try {
      await actions.createPolicy(body);
      setMsg(<div className="banner info" style={{ borderLeftColor: 'var(--success)' }}>{IC.check}<div><b>Policy created</b> — new active version recorded and the company threshold updated.</div></div>);
    } catch (e) { setMsg(<div className="banner err">{IC.alert}<div><b>{e.code}:</b> {e.message}</div></div>); }
  }
  const latestV = state.policies.reduce((mx, p) => Math.max(mx, p.version), 0);

  return (
    <div className="view active"><div className="view-body">
      <div className="grid g-2">
        <div className="card"><div className="card-h"><h2>Active policy</h2><span className="right"><span className="badge b-approved">v{active ? active.version : '—'}</span></span></div>
          <div className="card-b">{active ? (
            <>
              <dl className="kv">
                <dt>Name</dt><dd>{active.name}</dd>
                <dt>Approval threshold</dt><dd>{money0(active.rules.approvalThresholdRupees)}</dd>
                <dt>Monthly budget</dt><dd>{active.rules.monthlyBudgetRupees ? money0(active.rules.monthlyBudgetRupees) : 'not set'}</dd>
                <dt>Duplicate window</dt><dd>{active.rules.duplicateWindowDays} days</dd>
                <dt>Max invoice age</dt><dd>{active.rules.maxInvoiceAgeDays} days</dd>
                <dt>Required fields</dt><dd>{(active.rules.requiredFields || []).join(', ')}</dd>
                <dt>Blocked vendors</dt><dd>{(active.rules.blockedVendors || []).join(', ') || 'none'}</dd>
                <dt>Currency</dt><dd>{active.rules.currency}</dd>
              </dl>
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>Policy is data in the <span className="mono">company_policies</span> collection — the Compliance Agent reads it; rule changes bump an immutable version number (audit-logged).</p>
            </>
          ) : <Empty>No policies configured — the Compliance Agent falls back to defaults.</Empty>}</div></div>
        <div className="card"><div className="card-h"><h2>Policy versions</h2><span className="sub">newest first</span></div>
          <div className="card-b"><ul className="tl">
            {state.policies.length ? [...state.policies].sort((a, b) => b.version - a.version).map(p => (
              <li className={p.active ? 'ok' : ''} key={p._id || p.version}>
                <span className="t">v{p.version} · {p.name} · {fmtD(p.createdAt)}{p.active ? ' · <b>active</b>' : ''}</span>
                <div className="d">threshold {money0(p.rules.approvalThresholdRupees)} · budget {p.rules.monthlyBudgetRupees ? money0(p.rules.monthlyBudgetRupees) : '—'} · dup window {p.rules.duplicateWindowDays}d</div>
              </li>
            )) : <Empty>No versions.</Empty>}
          </ul></div></div>
      </div>
      {admin ? (
        <div className="card section-gap"><div className="card-h"><h2>Create a new policy version</h2><span className="sub">POST /api/v1/policies (admin)</span></div>
          <div className="card-b">
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(200px,100%),1fr))', gap: 12 }}>
              <div className="field"><label>Policy name</label><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field"><label>Approval threshold (₹)</label><input type="number" min="0" value={form.threshold} onChange={e => setForm({ ...form, threshold: e.target.value })} /></div>
              <div className="field"><label>Monthly budget (₹, optional)</label><input type="number" min="0" placeholder="e.g. 200000" value={form.budget} onChange={e => setForm({ ...form, budget: e.target.value })} /></div>
              <div className="field"><label>Duplicate window (days)</label><input type="number" min="1" value={form.dup} onChange={e => setForm({ ...form, dup: e.target.value })} /></div>
              <div className="field"><label>Blocked vendors (comma-separated)</label><input placeholder="Quickfix Traders" value={form.blocked} onChange={e => setForm({ ...form, blocked: e.target.value })} /></div>
            </div>
            <div className="flex"><button className="btn primary" onClick={create}>{IC.zap} Create policy v{latestV + 1}</button></div>
            <div className="section-gap">{msg}</div>
          </div></div>
      ) : <div className="banner info section-gap">{IC.info}<div>Only <b>admin</b> can create or change policies. The simulator below is read-only.</div></div>}
      <div className="card section-gap"><div className="card-h"><h2>Policy simulator</h2><span className="sub">preview how the active policy treats an invoice</span>
        <span className="right"><select value={simInv || ''} aria-label="Choose invoice to simulate" onChange={e => setSimInv(e.target.value)}>
          {state.invoices.length ? state.invoices.map(x => <option key={x.id} value={x.id}>{invLabel(x)} — {money0(x.grandTotal)} ({STATUS_LABEL[x.status]})</option>) : <option>—</option>}
        </select></span></div>
        <div className="card-b">
          {sim ? (
            <>
              <div className="reasons" style={{ fontSize: 13 }}>
                {sim.rows.map(([col, icon, txt], ix) => <span key={ix}><span style={{ color: col, display: 'inline-flex' }}>{icon}</span><span>{txt}</span></span>)}
              </div>
              <div className={`banner ${sim.bad ? 'err' : 'info'} section-gap`} style={!sim.bad ? { borderLeftColor: 'var(--success)', color: 'var(--text)' } : {}}>
                {IC.info}<div><b>Verdict:</b> {sim.over ? 'this invoice would pause at <b>Human Approval</b>.' : sim.missing ? 'this invoice would fail verification until fields are corrected.' : sim.blocked ? 'this vendor is blocked — the invoice would be flagged before processing.' : 'this invoice would flow through without human intervention.'}</div></div>
            </>
          ) : <Empty>No invoices to simulate.</Empty>}
        </div></div>
    </div></div>
  );
}

/* ================= TEAM (admin) ================= */
export function Team() {
  const { state, actions } = useStore();
  const role = (state.user && state.user.role) || 'viewer';
  const admin = role === 'admin';
  const [nu, setNu] = useState({ name: '', email: '', pass: '', role: 'accountant' });
  const [msg, setMsg] = useState(null);

  async function update(id, patch) {
    try { await actions.updateUser(id, patch); actions.toast('<b>Member updated.</b>'); }
    catch (e) { actions.toast(`<b>${e.code}:</b> ${e.message}`); }
  }
  async function create() {
    try {
      await actions.createUser({ name: nu.name.trim(), email: nu.email.trim(), password: nu.pass, role: nu.role });
      setMsg(<div className="banner info" style={{ borderLeftColor: 'var(--success)' }}>{IC.check}<div><b>Member created</b> with role {nu.role}.</div></div>);
      setNu({ name: '', email: '', pass: '', role: 'accountant' });
    } catch (e) { setMsg(<div className="banner err">{IC.alert}<div><b>{e.code}:</b> {e.message}</div></div>); }
  }

  return (
    <div className="view active"><div className="view-body">
      <div className="card"><div className="card-h"><h2>Company members</h2><span className="sub">GET /api/v1/users (admin)</span></div>
        <TableWrap thead={<tr><th>Member</th><th>Role</th><th>Status</th><th>Joined</th><th>Actions</th></tr>}>
          {state.users.length ? state.users.map(u => (
            <tr key={u.id}>
              <td><span className="cellmain">{u.name}</span><span className="cellsub" style={{ display: 'block' }}>{u.email}</span></td>
              <td><span className="badge b-neutral">{u.role}</span></td>
              <td>{u.isActive ? <span className="badge b-approved">Active</span> : <span className="badge b-rejected">Disabled</span>}</td>
              <td>{fmtD(u.createdAt)}</td>
              <td>{admin && u.id !== (state.user && state.user.id) ? (
                <span className="flex" style={{ gap: 6 }}>
                  <select value={u.role} aria-label="Change role" style={{ fontSize: 12, padding: '4px 8px' }} onChange={e => update(u.id, { role: e.target.value })}>
                    {['admin', 'manager', 'accountant', 'viewer'].map(r => <option key={r}>{r}</option>)}
                  </select>
                  <button className="btn sm" onClick={() => update(u.id, { isActive: !u.isActive })}>{u.isActive ? 'Disable' : 'Enable'}</button>
                </span>
              ) : <span className="muted">—</span>}</td>
            </tr>
          )) : <tr><td colSpan="5"><Empty>No members loaded.</Empty></td></tr>}
        </TableWrap>
      </div>
      {admin ? (
        <>
          <div className="card section-gap"><div className="card-h"><h2>Add a member</h2><span className="sub">POST /api/v1/users (admin)</span></div>
            <div className="card-b">
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(200px,100%),1fr))', gap: 12 }}>
                <div className="field"><label>Name</label><input placeholder="Full name" value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} /></div>
                <div className="field"><label>Email</label><input type="email" placeholder="name@company.com" value={nu.email} onChange={e => setNu({ ...nu, email: e.target.value })} /></div>
                <div className="field"><label>Password (min 8)</label><input type="password" placeholder="temporary password" value={nu.pass} onChange={e => setNu({ ...nu, pass: e.target.value })} /></div>
                <div className="field"><label>Role</label><select value={nu.role} onChange={e => setNu({ ...nu, role: e.target.value })}>
                  <option>accountant</option><option>manager</option><option>viewer</option><option>admin</option></select></div>
              </div>
              <button className="btn primary" onClick={create}>{IC.zap} Create member</button>
              <div className="section-gap">{msg}</div>
            </div></div>
          <div className="banner info section-gap">{IC.info}<div>Roles: <b>admin</b> full control · <b>manager</b> reviews and approves · <b>accountant</b> uploads and processes · <b>viewer</b> read-only (auditor). Approval decisions require manager/admin and self-approval is blocked unless admin.</div></div>
        </>
      ) : <div className="banner info section-gap">{IC.info}<div>Only <b>admin</b> can manage team members.</div></div>}
    </div></div>
  );
}

/* ================= AUDIT TIMELINE ================= */
export function Audit() {
  const { state, actions, loadAudit } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { loadAudit().catch(() => {}); setTick(x => x + 1); }, 600);
    return () => clearTimeout(t);
  }, []);
  const f = state.ui.auditF;
  const groups = { all: [''], invoices: ['invoice.'], workflow: ['workflow.'], approvals: ['approval.'], policy: ['policy.'], users: ['user.'], auth: ['auth.'] };
  const evs = state.audit.filter(e => (groups[f] || ['']).some(p => e.action.startsWith(p)));
  return (
    <div className="view active"><div className="view-body" data-tick={tick}>
      <div className="card"><div className="card-h"><h2>Activity timeline</h2><span className="sub">append-only · tenant-scoped · GET /audit-logs</span>
        <span className="right"><select value={f} aria-label="Filter audit events" onChange={e => actions.setUi({ auditF: e.target.value })}>
          {[['all', 'All events'], ['invoices', 'Invoices'], ['workflow', 'Workflows'], ['approvals', 'Approvals'], ['policy', 'Policies'], ['users', 'Users'], ['auth', 'Auth']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></span></div>
        <div className="card-b"><ul className="tl">
          {evs.length ? evs.slice(0, 60).map((e, ix) => {
            const bad = e.action.includes('failed') || e.action.includes('rejected') || e.action.includes('deleted');
            const warn = e.action.includes('flagged') || e.action.includes('processing_started') || e.action.includes('uploaded');
            return (
              <li className={bad ? 'bad' : warn ? 'warn' : 'ok'} key={ix}>
                <span className="t">{fmtDT(e.createdAt)} · <b>{(e.actor && (e.actor.email || e.actor.role)) || 'system'}</b> · <span className="mono">{e.action}</span>{e.resourceType ? ' · ' + e.resourceType + (e.resourceId ? ' ' + e.resourceId : '') : ''}</span>
                <div className="d">{e.metadata && Object.keys(e.metadata).length ? jpretty(e.metadata).slice(0, 220) : ''}</div>
              </li>
            );
          }) : <Empty>No events.</Empty>}
        </ul></div></div>
    </div></div>
  );
}

/* ================= SETTINGS ================= */


export function Settings() {
  const { state, actions } = useStore();

  const u = state.user || {};
  const admin = u.role === 'admin';
  const co = state.company || {};

  const [coForm, setCoForm] = useState({
    name: co.name || '',
    gstin: co.gstin || '',
    threshold: co.settings?.approvalThresholdRupees ?? '',
    budget: co.settings?.monthlyBudgetRupees ?? '',
  });

  const [coMsg, setCoMsg] = useState(null);
  const [apiUrl, setApiUrl] = useState(getBaseUrl());
  const [apiMsg, setApiMsg] = useState(null);

  // Synchronize company details when the company data changes.
  useEffect(() => {
    setCoForm({
      name: co.name || '',
      gstin: co.gstin || '',
      threshold: co.settings?.approvalThresholdRupees ?? '',
      budget: co.settings?.monthlyBudgetRupees ?? '',
    });
  }, [
    co.name,
    co.gstin,
    co.settings?.approvalThresholdRupees,
    co.settings?.monthlyBudgetRupees,
  ]);

  // Update form fields.
  function updateCompanyField(field, value) {
    setCoForm(prev => ({
      ...prev,
      [field]: value,
    }));
  }

  // Save company settings.
  async function saveCompany() {
    const name = coForm.name.trim();
    const gstin = coForm.gstin.trim().toUpperCase();
    const threshold = Number(coForm.threshold || 0);
    const budget = String(coForm.budget).trim()
      ? Number(coForm.budget)
      : null;

    if (!name) {
      setCoMsg(
        <div className="banner err">
          {IC.alert}
          <div>Company name is required.</div>
        </div>
      );
      return;
    }

    if (!Number.isFinite(threshold) || threshold < 0) {
      setCoMsg(
        <div className="banner err">
          {IC.alert}
          <div>Approval threshold must be a valid non-negative amount.</div>
        </div>
      );
      return;
    }

    if (budget !== null && (!Number.isFinite(budget) || budget < 0)) {
      setCoMsg(
        <div className="banner err">
          {IC.alert}
          <div>Monthly budget must be a valid non-negative amount.</div>
        </div>
      );
      return;
    }

    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) {
      setCoMsg(
        <div className="banner err">
          {IC.alert}
          <div>GSTIN must contain exactly 15 alphanumeric characters.</div>
        </div>
      );
      return;
    }

    setCoMsg(
      <div className="banner info">
        {IC.refresh}
        <div>Saving company settings...</div>
      </div>
    );

    try {
      await actions.saveCompany({
        name,
        gstin: gstin || null,
        settings: {
          approvalThresholdRupees: threshold,
          monthlyBudgetRupees: budget,
        },
      });

      setCoMsg(
        <div
          className="banner info"
          style={{ borderLeftColor: 'var(--success)' }}
        >
          {IC.check}
          <div>
            <b>Company settings saved successfully.</b>
          </div>
        </div>
      );
    } catch (e) {
      setCoMsg(
        <div className="banner err">
          {IC.alert}
          <div>
            <b>{e.code || 'ERROR'}:</b>{' '}
            {e.message || 'Unable to save company settings.'}
          </div>
        </div>
      );
    }
  }

  // Test backend connection using the entered URL.
  async function testConn() {
    const url = apiUrl.trim();

    if (!url) {
      setApiMsg(
        <div className="banner err">
          {IC.alert}
          <div>Please enter a backend URL.</div>
        </div>
      );
      return;
    }

    try {
      const parsed = new URL(url);

      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Invalid URL protocol.');
      }
    } catch {
      setApiMsg(
        <div className="banner err">
          {IC.alert}
          <div>Please enter a valid HTTP or HTTPS backend URL.</div>
        </div>
      );
      return;
    }

    setApiMsg(
      <div className="banner info">
        {IC.refresh}
        <div>Testing {url}...</div>
      </div>
    );

    try {
      // Apply the entered URL before making the health request.
      setBaseUrl(url);

      const j = await testHealth();

      setApiMsg(
        <div
          className="banner info"
          style={{ borderLeftColor: 'var(--success)' }}
        >
          {IC.check}
          <div>
            <b>Backend reachable:</b>{' '}
            {j.service || 'companyos-backend'}
            {' · uptime '}
            {String(j.uptimeSeconds ?? '?')}s.
          </div>
        </div>
      );
    } catch (e) {
      setApiMsg(
        <div className="banner err">
          {IC.alert}
          <div>
            <b>Connection failed:</b>{' '}
            {e.message || 'Unable to reach backend.'}
            <br />
            Check the backend URL, backend status and CORS configuration.
          </div>
        </div>
      );
    }
  }

  // Save backend URL.
  function saveApiUrl() {
    const url = apiUrl.trim();

    try {
      const parsed = new URL(url);

      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Invalid protocol.');
      }

      setBaseUrl(url);

      actions.toast('<b>Backend URL saved.</b> Reload to reconnect.');

      setApiMsg(
        <div
          className="banner info"
          style={{ borderLeftColor: 'var(--success)' }}
        >
          {IC.check}
          <div>Backend URL saved successfully.</div>
        </div>
      );
    } catch {
      setApiMsg(
        <div className="banner err">
          {IC.alert}
          <div>Please enter a valid HTTP or HTTPS URL.</div>
        </div>
      );
    }
  }

  return (
    <div className="view active">
      <div className="view-body">

        {/* PROFILE AND COMPANY SETTINGS */}
        <div className="grid g-2">

          <div className="card">
            <div className="card-h">
              <h2>Profile</h2>
            </div>

            <div className="card-b">
              <dl className="kv">

                <dt>Name</dt>
                <dd>{u.name || '—'}</dd>

                <dt>Email</dt>
                <dd>{u.email || '—'}</dd>

                <dt>Role</dt>
                <dd>
                  <span className="badge b-neutral">
                    {u.role || 'viewer'}
                  </span>

                  <span
                    className="muted"
                    style={{ fontSize: 11.5 }}
                  >
                    {' '}viewer &lt; accountant &lt; manager &lt; admin
                  </span>
                </dd>

                <dt>Company</dt>
                <dd>
                  {co.name || '—'}
                  {co.gstin ? (
                    <>
                      {' · '}
                      <span className="mono">{co.gstin}</span>
                    </>
                  ) : null}
                </dd>

              </dl>
            </div>
          </div>

          <div className="card">
            <div className="card-h">
              <h2>Company &amp; policy defaults</h2>

              <span className="sub">
                {admin
                  ? 'PATCH /companies/current'
                  : 'read-only for your role'}
              </span>
            </div>

            <div className="card-b">

              <div className="field">
                <label>Company name</label>

                <input
                  value={coForm.name}
                  disabled={!admin}
                  onChange={e =>
                    updateCompanyField('name', e.target.value)
                  }
                />
              </div>

              <div className="field">
                <label>GSTIN</label>

                <input
                  value={coForm.gstin}
                  disabled={!admin}
                  maxLength={15}
                  placeholder="15-character GSTIN"
                  onChange={e =>
                    updateCompanyField(
                      'gstin',
                      e.target.value.toUpperCase()
                    )
                  }
                />
              </div>

              <div
                className="grid"
                style={{
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                }}
              >

                <div className="field">
                  <label>Approval threshold (₹)</label>

                  <input
                    type="number"
                    min="0"
                    value={coForm.threshold}
                    disabled={!admin}
                    onChange={e =>
                      updateCompanyField('threshold', e.target.value)
                    }
                  />
                </div>

                <div className="field">
                  <label>Monthly budget (₹)</label>

                  <input
                    type="number"
                    min="0"
                    value={coForm.budget}
                    disabled={!admin}
                    onChange={e =>
                      updateCompanyField('budget', e.target.value)
                    }
                  />
                </div>

              </div>

              {admin ? (
                <>
                  <button
                    className="btn primary sm"
                    onClick={saveCompany}
                  >
                    Save company settings
                  </button>

                  <div className="section-gap">
                    {coMsg}
                  </div>
                </>
              ) : (
                <p
                  className="muted"
                  style={{ fontSize: 12 }}
                >
                  Only admin can edit company settings.
                </p>
              )}

            </div>
          </div>

        </div>

        {/* APPEARANCE AND BACKEND CONNECTION */}
        <div className="grid g-2 section-gap">

          <div className="card">
            <div className="card-h">
              <h2>Appearance</h2>
            </div>

            <div className="card-b">

              <div className="chips">

                <button
                  style={
                    state.ui.theme === 'light'
                      ? {
                          borderColor: 'var(--primary)',
                          color: 'var(--primary)',
                        }
                      : {}
                  }
                  onClick={() => actions.setTheme('light')}
                >
                  ☀ Light workspace
                </button>

                <button
                  style={
                    state.ui.theme === 'dark'
                      ? {
                          borderColor: 'var(--primary)',
                          color: 'var(--primary)',
                        }
                      : {}
                  }
                  onClick={() => actions.setTheme('dark')}
                >
                  🌙 Dark workspace
                </button>

              </div>

              <p
                className="muted"
                style={{ fontSize: 12, marginTop: 10 }}
              >
                The sidebar stays dark navy in both modes.
                Preference is remembered on this device.
              </p>

            </div>
          </div>

          <div className="card">
            <div className="card-h">

              <h2>Backend connection</h2>

              <span className="right">
                <span className="chip live">
                  <span className="dot" />
                  LIVE
                </span>
              </span>

            </div>

            <div className="card-b">

              <div className="field">
                <label>Backend base URL</label>

                <input
                  type="url"
                  value={apiUrl}
                  placeholder="http://localhost:5000/api/v1"
                  onChange={e => setApiUrl(e.target.value)}
                />
              </div>

              <div className="connrow">

                <button
                  className="btn sm"
                  onClick={testConn}
                >
                  Test /health
                </button>

                <button
                  className="btn primary sm"
                  onClick={saveApiUrl}
                >
                  Save URL
                </button>

                <button
                  className="btn ghost sm"
                  onClick={() => actions.logout()}
                >
                  Sign out
                </button>

              </div>

              <p
                className="muted"
                style={{ fontSize: 11.5, marginTop: 10 }}
              >
                The browser talks only to the Express backend.
                The AI Engine is never exposed directly.
                The Backend is the only public API.
                If requests fail, check the backend status and
                CORS configuration.
              </p>

              <div className="section-gap">
                {apiMsg}
              </div>

            </div>
          </div>

        </div>

      </div>
    </div>
  );
}

