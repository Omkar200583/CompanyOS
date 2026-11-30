import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/** MongoDB connection for the backend's own database. */
export async function connectDatabase(uri?: string): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  mongoose.set('strictQuery', true);
  const target = uri ?? env.MONGO_URI;
  logger.info('Connecting backend to MongoDB');
  await mongoose.connect(target, { serverSelectionTimeoutMS: 8000 });
  logger.info('Backend MongoDB connected');
}

export async function closeDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.connection.close();
  logger.info('Backend MongoDB connection closed');
}
