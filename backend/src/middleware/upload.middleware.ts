import multer from 'multer';
import type { Request } from 'express';
import { saveUpload } from '../services/storage.service.js';
import { BadRequestError } from '../utils/errors.js';
import type { AuthedRequest } from './auth.middleware.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']);
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

/**
 * Secure invoice upload: in-memory upload -> storage service writes to
 * DATA_DIR/uploads/<companyId>/ with a random name and checksum.
 */
export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 10 },
  fileFilter: (_req: Request, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new BadRequestError(`Unsupported file type: ${file.mimetype}. Allowed: PDF, PNG, JPEG`));
      return;
    }
    cb(null, true);
  },
}).array('invoices', 10);

/** Converts uploaded files into stored files on disk and attaches them to the request. */
export function processUploads(req: Request): Array<StoredUpload> {
  const user = (req as AuthedRequest).user;
  const files = (req as Request & { files?: Express.Multer.File[] }).files ?? [];
  if (!files.length) {
    throw new BadRequestError('No invoice files uploaded (field name: "invoices")');
  }
  return files.map((file) =>
    saveUpload({
      companyId: user.companyId!,
      originalName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    }),
  );
}

export interface StoredUpload {
  originalName: string;
  storedName: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
}
