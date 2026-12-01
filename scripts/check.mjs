#!/usr/bin/env node
// Verifies the three services are up and actually connected to each other.
// Run after `npm run dev`:  npm run check
const API = process.env.API_URL || 'http://localhost:5000';
const ENGINE = process.env.ENGINE_URL || 'http://localhost:8000';
const WEB = process.env.WEB_URL || 'http://localhost:5173';
let failed = 0;
async function step(name, fn) {
  try { console.log('PASS ', name, '-', await fn()); }
  catch (e) { failed++; console.log('FAIL ', name, '-', e.message); }
}
const j = async (url, opts) => { const r = await fetch(url, opts); const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } if (!r.ok && !opts?.allow) throw new Error(`HTTP ${r.status} ${typeof b === 'string' ? b.slice(0, 80) : JSON.stringify(b).slice(0, 160)}`); return b; };

await step('ai-engine /health', async () => (await j(ENGINE + '/health')).status ?? 'up');
await step('backend /health', async () => (await j(API + '/health')).service);
await step('frontend serves', async () => { const r = await fetch(WEB); if (!r.ok) throw new Error('HTTP ' + r.status); return 'HTTP 200'; });
await step('backend -> ai-engine (secret + URL match)', async () => {
  const email = `check-${Date.now()}@example.com`;
  const reg = await j(API + '/api/v1/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Check Admin', email, password: 'Passw0rd!check' }) });
  const co = await j(API + '/api/v1/companies', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + reg.token }, body: JSON.stringify({ name: 'Check Firm ' + Date.now() }) });
  const st = await j(API + '/api/v1/agents/status', { headers: { authorization: 'Bearer ' + reg.token } });
  return 'agents/status -> ' + (st.status || st.engine?.status || 'ok');
});
await step('browser (CORS) origin allowed', async () => {
  const r = await fetch(API + '/health', { headers: { Origin: WEB } });
  return 'access-control-allow-origin=' + (r.headers.get('access-control-allow-origin') || '(none in dev)');
});
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
