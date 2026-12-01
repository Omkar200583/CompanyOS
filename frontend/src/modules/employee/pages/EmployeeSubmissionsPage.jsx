import React from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { isInFlight } from '../../../shared/utilities/jobStatus.js';

/** EMPLOYEE → Work Submissions: deliverables produced for each engagement. */
export default function EmployeeSubmissionsPage() {
  const { state, actions } = useStore();
  const requests = state.serviceRequests || [];
  const completed = requests.filter((r) => r.processingStatus === 'COMPLETED');
  const inFlight = requests.filter((r) => isInFlight(r.processingStatus));

  return (
    <Page
      title="Work Submissions"
      subtitle="Deliverables you have signed off and those still in flight. Final PDFs are downloadable per engagement."
    >
      <Section title="Completed submissions" sub="released deliverables">
        {completed.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Engagement</th><th>Department</th><th>SLA due</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {completed.map((r) => (
                  <tr key={r.id}>
                    <td><span className="cellmain">{r.title}</span></td>
                    <td><span className="chip">{r.requestedDomain}</span></td>
                    <td>{fmtDT(r.slaDueAt)}</td>
                    <td><StatusBadge value="COMPLETED" /></td>
                    <td>
                      <button
                        className="btn sm ghost"
                        onClick={() => actions.downloadDeliverablePdf(r.id).catch((e) => actions.toast(e.message || 'Download failed'))}
                      >
                        Deliverable PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>Nothing submitted yet.</Empty>}
      </Section>

      <Section title="In-flight work" sub="engagements still being produced">
        {inFlight.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Engagement</th><th>Department</th><th>Status</th><th>SLA due</th><th></th></tr></thead>
              <tbody>
                {inFlight.map((r) => (
                  <tr key={r.id}>
                    <td><span className="cellmain">{r.title}</span></td>
                    <td><span className="chip">{r.requestedDomain}</span></td>
                    <td><StatusBadge value={r.processingStatus} /></td>
                    <td>{fmtDT(r.slaDueAt)}</td>
                    <td><Link className="btn sm ghost" to={`/employee/tasks/${r.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No work in flight.</Empty>}
      </Section>
    </Page>
  );
}
