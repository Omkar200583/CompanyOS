import React from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';

/** CUSTOMER → Documents: everything uploaded across your engagements. */
export default function CustomerDocumentsPage() {
  const { state } = useStore();
  const requests = state.serviceRequests || [];
  const docs = requests.flatMap((sr) => (sr.inputDocuments || []).map((d) => ({ ...d, req: sr })));

  return (
    <Page
      title="Documents"
      subtitle="All files attached to your service requests. New documents are attached when creating a request or from a request's tracking page."
      actions={<Link className="btn primary" to="/user/requests">Go to requests</Link>}
    >
      <Section title="Document vault" sub={`${docs.length} document(s) across ${requests.length} engagement(s)`}>
        {docs.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Document</th><th>Type</th><th>Engagement</th><th>Uploaded</th></tr></thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.documentId}>
                    <td><span className="cellmain">{d.originalName}</span></td>
                    <td><span className="chip">{d.documentType || 'client-doc'}</span></td>
                    <td><Link to={`/user/requests/${d.req.id}`}>{d.req.title}</Link></td>
                    <td>{fmtDT(d.uploadedAt || d.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No documents uploaded yet — attach files when creating a service request or from its tracking page.</Empty>
        )}
      </Section>
    </Page>
  );
}
