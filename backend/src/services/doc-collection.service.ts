import { ServiceRequestModel } from '../models/service-request.model.js';
import { ServiceCatalogModel } from '../models/service-catalog.model.js';
import { emitNotification } from './notification.service.js';

export interface DocumentChecklistItem {
  serviceRequestId: string;
  clientCompanyId: string;
  title: string;
  requestedDomain: string;
  processingStatus: string;
  requiredDocumentTypes: string[];
  uploadedDocumentTypes: string[];
  missingDocumentTypes: string[];
  completenessPercent: number;
  isComplete: boolean;
}

export interface DocumentCollectionSummary {
  firmId: string;
  clientCompanyId: string | null;
  generatedAt: string;
  totalOpenRequests: number;
  completeCount: number;
  incompleteCount: number;
  averageCompletenessPercent: number;
  items: DocumentChecklistItem[];
}

export async function getDocumentCollectionStatus(
  firmId: string,
  clientCompanyId?: string | null,
): Promise<DocumentCollectionSummary> {
  const query: Record<string, unknown> = {
    firmId,
    processingStatus: { $in: ['DRAFT', 'DOCS_PENDING', 'IN_PROGRESS', 'AWAITING_EXPERT', 'SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'REQUEST_CHANGES'] },
  };
  if (clientCompanyId) query.clientCompanyId = clientCompanyId;

  const openRequests = await ServiceRequestModel.find(query).sort({ createdAt: -1 }).lean();
  const serviceIds = [...new Set(openRequests.map((r) => r.serviceId))];
  const services = await ServiceCatalogModel.find({ _id: { $in: serviceIds } }).lean();
  const serviceMap = new Map(services.map((s) => [String(s._id), s]));

  let completeCount = 0;
  let incompleteCount = 0;
  let totalPercent = 0;

  const items: DocumentChecklistItem[] = openRequests.map((sr) => {
    const svc = serviceMap.get(sr.serviceId);
    const required = svc?.requiredDocumentTypes ?? [];
    const uploadedDocs = sr.inputDocuments ?? [];
    const uploadedTypes = [...new Set(uploadedDocs.map((d) => d.documentType))];
    const uploadedSet = new Set(uploadedTypes);

    const missing =
      required.length === 0
        ? []
        : uploadedDocs.length === 0
          ? [...required]
          : required.filter((reqType) => !uploadedSet.has(reqType));

    const isComplete = missing.length === 0;
    const completenessPercent =
      required.length === 0
        ? 100
        : Math.max(0, Math.min(100, Math.round(((required.length - missing.length) / required.length) * 100)));

    if (isComplete) completeCount += 1;
    else incompleteCount += 1;
    totalPercent += completenessPercent;

    return {
      serviceRequestId: String(sr._id),
      clientCompanyId: sr.clientCompanyId,
      title: sr.title,
      requestedDomain: sr.requestedDomain,
      processingStatus: sr.processingStatus,
      requiredDocumentTypes: required,
      uploadedDocumentTypes: uploadedTypes,
      missingDocumentTypes: missing,
      completenessPercent,
      isComplete,
    };
  });

  const averageCompletenessPercent =
    items.length === 0 ? 100 : Math.round(totalPercent / items.length);

  return {
    firmId,
    clientCompanyId: clientCompanyId ?? null,
    generatedAt: new Date().toISOString(),
    totalOpenRequests: items.length,
    completeCount,
    incompleteCount,
    averageCompletenessPercent,
    items,
  };
}

export async function triggerMissingDocumentReminders(
  firmId: string,
  clientCompanyId?: string | null,
): Promise<{ summary: DocumentCollectionSummary; remindersSent: number; updatedToDocsPending: number }> {
  const summary = await getDocumentCollectionStatus(firmId, clientCompanyId);
  let remindersSent = 0;
  let updatedToDocsPending = 0;

  for (const item of summary.items) {
    if (item.isComplete || item.missingDocumentTypes.length === 0) continue;

    if (item.processingStatus === 'DRAFT' || item.processingStatus === 'SUBMITTED' || item.processingStatus === 'DOCUMENT_PENDING') {
      await ServiceRequestModel.updateOne(
        { _id: item.serviceRequestId, firmId, processingStatus: { $in: ['DRAFT', 'SUBMITTED', 'DOCUMENT_PENDING'] } },
        { $set: { processingStatus: 'DOCUMENT_PENDING' } },
      );
      updatedToDocsPending += 1;
    }

    const dedupeKey = `missing-docs:${item.serviceRequestId}:${[...item.missingDocumentTypes].sort().join(',')}`;
    await emitNotification({
      firmId,
      clientCompanyId: item.clientCompanyId,
      recipientScope: 'all',
      type: 'MISSING_DOCUMENTS',
      severity: 'warning',
      title: `Action Required: Upload ${item.missingDocumentTypes.join(', ')}`,
      message: `Service request "${item.title}" (${item.completenessPercent}% complete) requires: ${item.missingDocumentTypes.join(', ')}.`,
      serviceRequestId: item.serviceRequestId,
      dedupeKey,
      metadata: {
        missingDocumentTypes: item.missingDocumentTypes,
        completenessPercent: item.completenessPercent,
        requestedDomain: item.requestedDomain,
      },
    });
    remindersSent += 1;
  }

  return { summary, remindersSent, updatedToDocsPending };
}