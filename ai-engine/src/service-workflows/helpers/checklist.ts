import type { ServiceDocumentRef } from '../types.js';

/**
 * Deterministic checklist validation: input fields and required document types.
 * Used by every service workflow as its first (intake) step and re-checked
 * before deliverable generation.
 */

export interface ChecklistItem {
  field: string;
  label: string;
  present: boolean;
  source: 'input' | 'document';
  detail: string;
}

export interface ChecklistResult {
  complete: boolean;
  missingFields: string[];
  missingDocuments: string[];
  items: ChecklistItem[];
}

function fieldHasValue(input: Record<string, unknown>, field: string): boolean {
  const value = input[field];
  if (value === undefined || value === null) return false;
  if (typeof value === 'string' && value.trim() === '') return false;
  if (Array.isArray(value) && value.length === 0) return false;
  if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) return false;
  return true;
}

export function evaluateChecklist(
  input: Record<string, unknown>,
  documents: ServiceDocumentRef[],
  requiredFields: string[],
  requiredDocumentTypes: string[],
): ChecklistResult {
  const items: ChecklistItem[] = [];
  const missingFields: string[] = [];
  const missingDocuments: string[] = [];

  for (const field of requiredFields) {
    const present = fieldHasValue(input, field);
    items.push({
      field,
      label: field,
      present,
      source: 'input',
      detail: present ? 'Provided in request payload' : 'Missing from request payload',
    });
    if (!present) missingFields.push(field);
  }

  const docTypes = new Set(documents.map((d) => d.documentType));
  for (const docType of requiredDocumentTypes) {
    const present = docTypes.has(docType);
    items.push({
      field: docType,
      label: docType,
      present,
      source: 'document',
      detail: present ? 'Document uploaded' : 'Document not uploaded yet',
    });
    if (!present) missingDocuments.push(docType);
  }

  return {
    complete: missingFields.length === 0 && missingDocuments.length === 0,
    missingFields,
    missingDocuments,
    items,
  };
}

/** Merge clarification data supplied by the client into the input payload. */
export function mergeClarificationData(
  input: Record<string, unknown>,
  data: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!data || typeof data !== 'object') return { ...input };
  return { ...input, ...data };
}
