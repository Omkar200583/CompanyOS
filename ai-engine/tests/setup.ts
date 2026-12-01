import fs from 'node:fs';
import { beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { connectDatabase } from '../src/services/database.service.js';

const URI_FILE = '/tmp/companyos-ai-test-mongo-uri';

beforeAll(async () => {
  if (!process.env.MONGO_URI) {
    try {
      process.env.MONGO_URI = fs.readFileSync(URI_FILE, 'utf8').trim();
    } catch {
      throw new Error('MONGO_URI not set: global-setup did not run');
    }
  }
  await connectDatabase();
});

afterAll(async () => {
  // Keep the shared connection open across test files (single fork);
  // the in-memory server is stopped by global teardown.
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.db?.command({ ping: 1 });
  }
});
