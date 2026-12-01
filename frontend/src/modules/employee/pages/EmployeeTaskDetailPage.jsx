import React, { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Field, Loading } from '../../../shared/components/ui.jsx';
import { useServiceRequestDetail } from '../../customer/hooks/useCustomerOps.js';
import { useExpertDecision } from '../hooks/useEmployeeOps.js';
import PendingDecisionActions from '../../../shared/components/PendingDecisionActions.jsx';
import { isReviewStatus } from '../../../shared/utilities/jobStatus.js';

/**
 * EMPLOYEE → Task Details: engagement context, documents, deliverable and
 * the expert decision form (POST /workbench/deliverables/:id/decision).
 */
export default function EmployeeTaskDetailPage() {
  const { taskId } = useParams();
  const backTo = useLocation().pathname.startsWith('/manager') ? '/manager/deliverable-reviews' : '/employee/tasks';
  const { state, actions } = useStore();
  const { record, status, deliverable, execution, loading, reload } = useServiceRequestDetail(taskId);
  const { submit, busyId } = useExpertDecision();
  const [notes, setNotes] = useState('');
  const [decision, setDecision] = useState('approve');

  if (loading && !record) return <Page title="Task details"><Loading /></Page>;
  if (!record) {
    return (
      <Page title="Task not found">
        <Empty>This engagement is not in your queue. <Link to="/employee/tasks">Back to tasks</Link>.</Empty>
      </Page>
    );
  }

  const docs = record.inputDocuments || [];
  const current = status?.processingStatus || record.processingStatus;
  const awaitingSignOff = isReviewStatus(current) && deliverable?.expertSignOff?.status === 'pending';
  const approval = execution?.pendingDecision?.code === 'approval' && current === 'APPROVAL_PENDING'
    ? execution.pendingDecision
    : null;

  return (
    <Page
      title={record.title}
      subtitle={`${record.requestedDomain} · SLA due ${fmtDT(record.slaDueAt)}`}
      actions={<Link className="btn ghost" to={backTo}>← Back</Link>}
    >
      <div className="grid g-2">
        <Section title="Engagement" sub="client request context">
          <div style={{ display: 'grid', gap: 7, fontSize: 13.5 }}>
            <div><b>Client:</b> {record.clientCompanyName || record.clientCompanyId || '—'}</div>
            <div><b>Department:</b> <span className="chip">{record.requestedDomain}</span></div>
            <div><b>Status:</b> <span className="badge b-processing">{status?.processingStatus || record.processingStatus}</span></div>
            <div><b>Scope:</b> <span className="cellsub">{record.description || '—'}</span></div>
          </div>
          <div style={{ marginTop: 10 }}>
            <b style={{ fontSize: 13 }}>Documents ({docs.length})</b>
            {docs.length ? docs.map((d) => (
              <div key={d.documentId} className="flex" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                <span style={{ fontSize: 13 }}>{d.originalName}</span>
                <span className="chip">{d.documentType || 'client-doc'}</span>
              </div>
            )) : <Empty>No documents attached.</Empty>}
          </div>
        </Section>

        <Section title="Expert decision" sub="POST /workbench/deliverables/:id/decision">
          {approval ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <b>{approval.title}</b>
              <div className="cellsub">{approval.message}</div>
              <PendingDecisionActions requestId={record.id} decision={approval} onDone={reload} />
            </div>
          ) : awaitingSignOff ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (notes.trim().length < 2) {
                  actions.toast('Enter review notes before submitting');
                  return;
                }
                try {
                  await submit(record.id, { decision, notes: notes.trim() });
                  setNotes('');
                  reload();
                } catch {
                  /* toast shown by hook */
                }
              }}
              style={{ display: 'grid', gap: 10 }}
            >
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, fontSize: 13.5 }}>
                <b>{deliverable.title || 'Deliverable'}</b>
                <p className="cellsub" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>
                  {deliverable.summary || deliverable.content || ''}
                </p>
              </div>
              <Field label="Decision">
                <select value={decision} onChange={(e) => setDecision(e.target.value)}>
                  <option value="approve">Approve — sign off deliverable</option>
                  <option value="request_revision">Request changes — send back to the client</option>
                  <option value="reject">Reject — close without delivery</option>
                </select>
              </Field>
              <Field label="Review notes">
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was checked or corrected…" />
              </Field>
              <button className="btn primary" type="submit" disabled={busyId === record.id}>
                {busyId === record.id ? 'Submitting…' : 'Submit decision'}
              </button>
            </form>
          ) : (
            <Empty>
              No deliverable awaiting sign-off for this engagement yet. The queue fills as the workflow reaches the
              expert review stage.
            </Empty>
          )}
          <div style={{ marginTop: 10 }}>
            <Link className="btn sm ghost" to="/employee/tasks">Legacy workbench →</Link>
          </div>
        </Section>
      </div>
    </Page>
  );
}
