import fs from 'node:fs';
import mongoose from 'mongoose';
import { beforeAll } from 'vitest';
import { startMockEngine } from './mock-ai-engine.js';

const URI_FILE = '/tmp/companyos-backend-test-mongo-uri';

/**
 * Test bootstrap. Runs BEFORE the test file's own imports are evaluated, so
 * everything here must configure process.env before importing src modules.
 */
if (!process.env.MONGO_URI) {
  process.env.MONGO_URI = fs.readFileSync(URI_FILE, 'utf8').trim();
}
process.env.AI_ENGINE_URL = await startMockEngine();

// Dynamic import so the database module reads the env configured above.
const { connectDatabase } = await import('../src/config/database.js');

beforeAll(async () => {
  await connectDatabase();
});

/** Drop all collections for a clean slate between test files. */
export async function resetDatabase(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) return;
  const collections = await db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}
