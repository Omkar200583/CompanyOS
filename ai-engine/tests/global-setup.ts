import { MongoMemoryServer } from 'mongodb-memory-server';
import fs from 'node:fs';

const URI_FILE = '/tmp/companyos-ai-test-mongo-uri';

/**
 * Global Vitest setup: boots an in-memory MongoDB once for the whole test
 * run and exposes its URI to the workers via process.env and a temp file.
 */
export default async function globalSetup(): Promise<ReturnType<() => Promise<void>>> {
  const mongod = await MongoMemoryServer.create({ instance: { port: 0 } });
  const uri = mongod.getUri('companyos-ai-test');
  process.env.MONGO_URI = uri;
  try {
    fs.writeFileSync(URI_FILE, uri);
  } catch {
    // Non-fatal: workers will rely on process.env.
  }
  (globalThis as unknown as { __COMPANYOS_MONGOD__?: MongoMemoryServer }).__COMPANYOS_MONGOD__ = mongod;
  return async () => {
    try {
      fs.rmSync(URI_FILE, { force: true });
    } catch {
      // ignore
    }
    await mongod.stop();
  };
}
