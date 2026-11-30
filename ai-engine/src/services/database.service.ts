import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * MongoDB connection for the AI Engine's own database.
 * The engine keeps its data (invoices, vendors, approvals, policies,
 * audit logs, workflow executions) fully independent from the backend.
 */

export async function connectDatabase(uri?: string): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  mongoose.set('strictQuery', true);
  const target = uri ?? env.MONGO_URI;
  logger.info({ target: sanitizeUri(target) }, 'Connecting AI Engine to MongoDB');
  await mongoose.connect(target, { serverSelectionTimeoutMS: 8000 });
  logger.info('AI Engine MongoDB connected');
}

export async function closeDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.connection.close();
  logger.info('AI Engine MongoDB connection closed');
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === 1;
}

/** Never log credentials embedded in a connection string. */
export function sanitizeUri(uri: string): string {
  try {
    const parsed = new URL(uri.replace('mongodb+srv://', 'https://').replace('mongodb://', 'https://'));
    return `${uri.split('://')[0]}://${parsed.host}${parsed.pathname}`;
  } catch {
    return '<unparseable-uri>';
  }
}
