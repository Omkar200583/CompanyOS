import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let demoConnection: mongoose.Connection | null = null;

export async function connectDemoDatabase(): Promise<void> {
  if (demoConnection?.readyState === 1) return;

  const connection = mongoose.createConnection(
    env.DEMO_DATA_MONGO_URI,
    {
      serverSelectionTimeoutMS: 8000,
      readPreference: 'primary',
    },
  );

  try {
    await connection.asPromise();
    demoConnection = connection;
    logger.info('CompanyOS demo database connected');
  } catch (error) {
    await connection.close().catch(() => undefined);
    throw error;
  }
}

export function getDemoDatabase() {
  if (!demoConnection?.db) {
    throw new Error('Demo database is not connected');
  }

  return demoConnection.db;
}

export async function closeDemoDatabase(): Promise<void> {
  if (!demoConnection) return;

  await demoConnection.close();
  demoConnection = null;

  logger.info('CompanyOS demo database connection closed');
}
