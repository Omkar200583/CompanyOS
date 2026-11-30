#!/usr/bin/env node
// Starts ai-engine (8000), backend (5000) and frontend (5173) together with
// prefixed logs. Ctrl+C stops all three. No extra dependencies needed.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svcs = [
  ['ai-engine', 'ai-engine', ['run', 'dev'], '\x1b[35m'],
  ['backend', 'backend', ['run', 'dev'], '\x1b[36m'],
  ['frontend', 'frontend', ['run', 'dev'], '\x1b[32m'],
];
const kids = [];
const isWin = process.platform === 'win32';
for (const [name, dir, args, color] of svcs) {
  const child = spawn(isWin ? 'npm.cmd' : 'npm', args, { cwd: join(root, dir), shell: isWin, env: process.env });
  const tag = `${color}[${name}]\x1b[0m `;
  const pipe = (stream) => stream.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => console.log(tag + l)));
  pipe(child.stdout); pipe(child.stderr);
  child.on('exit', (code) => { console.log(`${tag}exited (${code})`); stop(); });
  kids.push(child);
}
function stop() { kids.forEach((k) => { try { k.kill('SIGTERM'); } catch {} }); setTimeout(() => process.exit(0), 300); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
