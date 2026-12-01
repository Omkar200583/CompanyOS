import { deleteFile } from '../../services/storage.service.js';

/** Thin alias so routes stay dependency-light in tests. */
export function storageDelete(filePath: string): void {
  deleteFile(filePath);
}
