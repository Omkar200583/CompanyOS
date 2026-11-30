#!/usr/bin/env node
// Live end-to-end run against REAL processes (mongod + ai-engine + backend).
// Usage: node scripts/e2e-live.mjs   (API_URL defaults to http://localhost:5000)
// Reports what actually happened per service; exits 1 if any hard check fails.
const API = process.env.API_URL || 'http://localhost:5000';
const stamp = Date.now();
let failures = 0;
const results = [];
const log = (ok, name, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' - ' + detail : ''}`); };

async function call(method, path, { token, json, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  if (form) body = form;
  const res = await fetch(`${API}${path}`, { method, headers, body });
  let data = null; try { data = await res.json(); } catch { /* non-json */ }
  return { status: res.status, data };
}

function pdf(text) {
  const content = `\nBT /F1 12 Tf 40 760 Td (${text.replace(/[()\\]/g, ' ')}) Tj ET`;
  const objs = ['1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${content.length} >>\nstream${content}\nendstream\nendobj\n`, '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'];
  let out = '%PDF-1.4\n'; const offs = [];
  for (const o of objs) { offs.push(out.length); out += o; }
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offs) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const upload = (buf, name, type) => { const f = new FormData(); f.append('documents', new Blob([buf], { type }), name); return f; };

const reg = await call('POST', '/api/v1/auth/register', { json: { name: 'Live Admin', email: `live-admin-${stamp}@example.com`, password: 'Passw0rd!123' } });
log(reg.status === 201, 'admin registers');
const adminToken = reg.data?.token;
const co = await call('POST', '/api/v1/companies', { token: adminToken, json: { name: `Live Firm ${stamp}`, gstin: '27AAAPZ1234C1ZV' } });
log(co.status === 201, 'firm created');

const cat = await call('GET', '/api/services/catalog', { token: adminToken });
const services = cat.data?.services ?? [];
log(services.length >= 8, 'catalog lists services', `${services.length} services`);

for (const svc of services) {
  const tag = svc.serviceDomain;
  const on = await call('POST', '/api/clients/onboard', { token: adminToken, json: { clientName: `Client ${tag} ${stamp}`, gstin: '27AABCA1234D1Z5', adminName: 'Client Admin', adminEmail: `c-${tag.toLowerCase()}-${stamp}@client.test`, adminPassword: 'ClientPass!123' } });
  if (on.status !== 201) { log(false, `${tag}: onboard client`, JSON.stringify(on.data)); continue; }
  const clientCompanyId = on.data.clientCompany.id;
  const login = await call('POST', '/api/v1/auth/login', { json: { email: on.data.users[0].email, password: 'ClientPass!123' } });
  const token = login.data?.token;
  await call('POST', '/api/subscriptions', { token, json: { clientCompanyId, serviceId: svc.id, billingCycle: 'monthly' } });
  const created = await call('POST', '/api/service-requests', { token, json: { clientCompanyId, serviceId: svc.id, title: `${tag} live run ${stamp}`, requestMetadata: tag === 'FINANCIAL_REPORTING' ? { period: '2026-11', reportType: 'invoice_summary', dataset: [{ date: '2026-11-02', vendorName: 'Acme', totalRupees: 11800, taxRupees: 1800, status: 'approved' }, { date: '2026-11-09', vendorName: 'Beta', totalRupees: 5900, taxRupees: 900, status: 'approved' }] } : { period: '2026-11' } } });
  if (![200, 201].includes(created.status)) { log(false, `${tag}: create request`, JSON.stringify(created.data)); continue; }
  const id = created.data.serviceRequest.id;

  const bad = await call('POST', `/api/service-requests/${id}/documents`, { token, form: upload(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(32, 0)]), 'x.pdf', 'application/pdf') });
  log(bad.status === 400, `${tag}: disguised executable rejected`, `HTTP ${bad.status}`);
  const good = await call('POST', `/api/service-requests/${id}/documents`, { token, form: upload(pdf(`Tax Invoice LIVE-${tag}-1 Vendor Co INR 11800 GST 18 percent`), 'doc.pdf', 'application/pdf') });
  log(good.status === 201, `${tag}: genuine PDF accepted`, `HTTP ${good.status}`);

  const submit = await call('POST', `/api/service-requests/${id}/submit`, { token });
  const sr = submit.data?.serviceRequest;
  const engine = submit.data?.execution?.engineStatus ?? submit.data?.engineStatus;
  const row = { service: tag, http: submit.status, processingStatus: sr?.processingStatus, engineStatus: engine, steps: submit.data?.execution?.steps?.length ?? 0, deliverable: Boolean(submit.data?.deliverable) };
  results.push(row);
  const outcome = row.deliverable ? 'produced deliverable' : (engine === 'awaiting_decision' ? 'paused: engine requested more input/decision (expected with minimal sample data)' : 'no deliverable');
  log(submit.status === 200 || submit.status === 202, `${tag}: request submitted`, `${outcome} | ${JSON.stringify(row)}`);
}
console.log('\nSUMMARY'); console.table(results);
process.exit(failures ? 1 : 0);
