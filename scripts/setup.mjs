#!/usr/bin/env node
// One-time setup: writes backend/.env, ai-engine/.env and frontend/.env with
// MATCHING secrets and URLs so the three services can talk to each other.
// Existing .env files are never overwritten unless you pass --force.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');
const hex = (n) => randomBytes(n).toString('hex');

const mongoBase = process.env.MONGO_BASE || 'mongodb://127.0.0.1:27017';
const jwt = hex(32);
const engineSecret = hex(32); // 64 chars: passes the backend's >= 32 rule in production

const files = {
  'backend/.env': `PORT=5000
NODE_ENV=development
MONGO_URI=${mongoBase}/companyos-backend
JWT_SECRET=${jwt}
AI_ENGINE_URL=http://localhost:8000
AI_ENGINE_SECRET=${engineSecret}
FRONTEND_URL=http://localhost:5173
`,
  'ai-engine/.env': `PORT=8000
NODE_ENV=development
MONGO_URI=${mongoBase}/companyos-ai
AI_ENGINE_SECRET=${engineSecret}
BACKEND_URL=http://localhost:5000
# Optional: add a Groq key for live LLM answers. Without it the engine uses its offline rule-based fallbacks.
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
`,
  'frontend/.env': `VITE_API_URL=http://localhost:5000/api/v1
VITE_RAZORPAY_KEY_ID=
`,
};

for (const [rel, body] of Object.entries(files)) {
  const p = join(root, rel);
  if (existsSync(p) && !force) {
    console.log(`kept    ${rel} (already exists; use --force to overwrite)`);
    continue;
  }
  writeFileSync(p, body, { mode: 0o600 });
  console.log(`wrote   ${rel}`);
}

// Sanity check: the two secrets must match.
const read = (rel, key) => (readFileSync(join(root, rel), 'utf8').match(new RegExp(`^${key}=(.*)$`, 'm')) || [])[1];
const a = read('backend/.env', 'AI_ENGINE_SECRET');
const b = read('ai-engine/.env', 'AI_ENGINE_SECRET');
if (!a || a !== b) {
  console.error('\nAI_ENGINE_SECRET differs between backend/.env and ai-engine/.env — they MUST match. Fix one of them.');
  process.exit(1);
}
console.log('\nOK: backend and ai-engine share the same AI_ENGINE_SECRET.');
console.log('Next: npm run install:all  then  npm run dev   (MongoDB must be running on ' + mongoBase + ')');
