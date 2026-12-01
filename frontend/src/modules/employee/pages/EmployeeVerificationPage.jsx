import React from 'react';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatusBadge, StatCard } from '../../../shared/components/ui.jsx';
import IC from '../../../components.jsx';
import { isDocumentStage } from '../../../shared/utilities/jobStatus.js';

/** EMPLOYEE → Document Verification: the documents attached to engagements. */
export default function EmployeeVerificationPage() {
  const { state } = useStore();
  const requests = state.serviceRequests || [];
  const docs = requests.flatMap((sr) => (sr.inputDocuments || []).map((d) => ({ ...d, req: sr })));
  const pendingDocs = docs.filter((d) => isDocumentStage(d.req.processingStatus));

  return (
    <Page
      title="Document Verification"
      subtitle="Client documents attached to engagements — verify completeness and type before submitting work through the workflow."
    >
      <div className="grid g-stats">
        <StatCard icon={IC.file} icBg="var(--primary-soft)" icColor="var(--primary)" val={docs.length} label="Documents on file" />
        <StatCard icon={IC.clock} icBg="var(--warning-soft)" icColor="var(--warning)" val={pendingDocs.length} label="In draft/pending requests" />
        <StatCard icon={IC.list} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={new Set(docs.map((d) => d.documentType || 'client-doc')).size} label="Distinct types" />
      </div>

      <Section title="Verification queue" sub="documents grouped by engagement">
        {docs.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Document</th><th>Type</th><th>Engagement</th><th>Status</th><th>Uploaded</th></tr></thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.documentId}>
                    <td><span className="cellmain">{d.originalName}</span></td>
                    <td><span className="chip">{d.documentType || 'client-doc'}</span></td>
                    <td>{d.req.title}</td>
                    <td><StatusBadge value={d.req.processingStatus} /></td>
                    <td>{fmtDT(d.uploadedAt || d.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No documents attached to current engagements.</Empty>}
      </Section>
    </Page>
  );
}
