import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import IC from '../../../components.jsx';
import { Page, Section, Empty, Loading, StatusBadge } from '../../../shared/components/ui.jsx';
import { useServiceRequestDetail } from '../hooks/useCustomerOps.js';
import { useStore } from '../../../store.jsx';
import PendingDecisionActions from '../../../shared/components/PendingDecisionActions.jsx';

/**
 * Lifecycle display. The backend (/service-requests/:id/status) now returns
 * canonical A2 stages; this page renders them directly and keeps the legacy
 * states visible through the API's `status` display field.
 */
const STEP_DESC = {
  SUBMITTED: 'Request created — documents can be attached.',
  DOCUMENT_PENDING: 'Waiting for required documents to be attached & submitted.',
  DOCUMENT_REVIEW: 'Documents received — queued for the AI workflow.',
  AI_PROCESSING: 'AI agents are processing your engagement.',
  HUMAN_REVIEW: 'AI output drafted — awaiting expert sign-off.',
  APPROVAL_PENDING: 'Expert approved — final authorization in progress.',
  QUALITY_CHECK: 'Quality check on the signed deliverable.',
  DELIVERABLE_READY: 'Deliverable finalised — ready for download.',
  COMPLETED: 'Deliverable released to you.',
  REQUEST_CHANGES: 'The reviewer requested changes or extra inputs — see the note below.',
  REJECTED: 'Request could not proceed — see firm notes.',
  FAILED: 'The AI workflow could not run. Nothing was delivered — use Retry below.',
  CANCELLED: 'This request was cancelled.',
  // legacy statuses (older requests)
  DRAFT: 'Request created — documents can be attached.',
  DOCS_PENDING: 'Waiting for required documents to be attached & submitted.',
  IN_PROGRESS: 'The department team is working on your engagement.',
  AWAITING_EXPERT: 'Deliverable drafted — awaiting expert sign-off.',
};

/** States in which the customer can attach more documents and (re)submit. */
const ACTIONABLE = ['SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'REQUEST_CHANGES', 'FAILED', 'DRAFT', 'DOCS_PENDING'];
/** States the customer may cancel (backend enforces the same rule). */
const CANCELLABLE = ['SUBMITTED', 'DOCUMENT_PENDING', 'DOCUMENT_REVIEW', 'REQUEST_CHANGES', 'FAILED', 'DRAFT', 'DOCS_PENDING'];

/** CUSTOMER → Request Tracking: timeline, documents and deliverable. */
export default function CustomerRequestDetailPage() {
  const { requestId } = useParams();
  const { state, actions } = useStore();
  const { record, status, deliverable, execution, loading, reload } = useServiceRequestDetail(requestId);
  const [docType, setDocType] = useState('');

  if (loading && !record) return <Page title="Request tracking"><Loading /></Page>;
  if (!record) {
    return (
      <Page title="Request not found">
        <Empty>This request is not in your account. <Link to="/user/requests">Back to requests</Link>.</Empty>
      </Page>
    );
  }

  const current = status?.processingStatus || record.processingStatus;
  const display = status?.status || record.status || current;
  const docs = record.inputDocuments || [];
  const requiredTypes =
    (state.serviceCatalog || []).find((s) => s.id === record.serviceId)?.requiredDocumentTypes || [];
  const uploadedTypes = new Set(docs.map((d) => d.documentType));
  const missingTypes = requiredTypes.filter((t) => !uploadedTypes.has(t));
  // Preselect the next missing checklist item.
  const selectedType = docType || missingTypes[0] || 'supporting_document';
  const stages = status?.stages || null;
  const history = record.statusHistory || [];
  const terminal = ['COMPLETED', 'REJECTED', 'CANCELLED'].includes(current);
  const slaLate = record.slaDueAt && new Date(record.slaDueAt).getTime() < Date.now() && !terminal;

  const cancelRequest = async () => {
    const reason = window.prompt('Why are you cancelling this request? (min 3 characters)');
    if (!reason || reason.trim().length < 3) return;
    try {
      await actions.cancelServiceRequest(record.id, reason.trim());
      actions.toast('Request cancelled');
      reload();
    } catch (err) {
      actions.toast(err.message || 'Cancel failed');
    }
  };

  return (
    <Page
      title={record.title}
      subtitle={`${record.requestedDomain} · created ${fmtDT(record.createdAt)}`}
      actions={<Link className="btn ghost" to="/user/requests">← All requests</Link>}
    >
      {record.changeRequestReason && (
        <div className="err-box show" style={{ marginBottom: 12 }}>
          ⚠ <b>Changes requested:</b> {record.changeRequestReason}
        </div>
      )}

      <div className="grid g-2">
        <Section title="Workflow status" sub={`status: ${display}`}>
          {stages ? (
            <div className="co-timeline">
              {stages.map((s, i) => (
                <div key={s.key} className={`co-tl-step${s.done && i < stages.length - 1 ? ' done' : !s.done && i === stages.findIndex((x) => !x.done) ? ' current' : ''}`}>
                  <span className="co-tl-dot">{s.done ? '✓' : i + 1}</span>
                  <div className="co-tl-body">
                    <b>{s.label}</b>
                    <div className="cellsub">{STEP_DESC[display] && i === stages.findIndex((x) => !x.done) ? '' : ''}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="co-timeline">
              <div className="co-tl-step current">
                <span className="co-tl-dot">•</span>
                <div className="co-tl-body"><b>{display}</b><div className="cellsub">{STEP_DESC[display] || ''}</div></div>
              </div>
            </div>
          )}
          {['FAILED', 'REJECTED', 'CANCELLED'].includes(current) && (
            <div className="co-tl-step current" style={{ marginTop: 6 }}>
              <span className="co-tl-dot">!</span>
              <div className="co-tl-body">
                <b>{display}</b>
                <div className="cellsub">
                  {current === 'FAILED' && (record.failureReason || status?.failureReason) ? ` (${record.failureReason || status?.failureReason})` : ''}
                  {current === 'CANCELLED' && record.cancelReason ? ` (${record.cancelReason})` : ''}
                  {current === 'REJECTED' && record.rejectionReason ? ` (${record.rejectionReason})` : ''}
                </div>
              </div>
            </div>
          )}
          <div className="flex" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <span className={`badge ${slaLate ? 'b-invalid' : 'b-uploaded'}`}>SLA due {fmtDT(record.slaDueAt)}</span>
            {record.retryCount > 0 && <span className="chip">retries: {record.retryCount}</span>}
            {status?.workflowStatus && <span className="chip">workflow: {status.workflowStatus}</span>}
          </div>
          {history.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <b style={{ fontSize: 13 }}>Status history</b>
              <div className="table-wrap" style={{ marginTop: 6 }}>
                <table>
                  <thead><tr><th>From → To</th><th>By</th><th>When</th><th>Reason</th></tr></thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={i}>
                        <td><span className="chip">{h.from}</span> → <span className="chip">{h.to}</span></td>
                        <td>{h.byName || h.byRole || h.by}</td>
                        <td>{fmtDT(h.at)}</td>
                        <td className="cellsub">{h.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Section>

        <Section title="Documents" sub={`${docs.length} file(s) attached`}>
          {docs.length ? docs.map((d) => (
            <div key={d.documentId} className="flex" style={{ justifyContent: 'space-between', padding: '5px 0' }}>
              <span><b style={{ fontSize: 13 }}>{d.originalName}</b></span>
              <span className="chip">{d.documentType || 'client-doc'}</span>
            </div>
          )) : <Empty>No documents attached yet.</Empty>}
          {requiredTypes.length > 0 && (
            <div className="flex" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {requiredTypes.map((t) => (
                <span key={t} className={`badge ${uploadedTypes.has(t) ? 'b-completed' : 'b-pending_approval'}`}>
                  {uploadedTypes.has(t) ? '✓' : 'Missing:'} {t.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          )}
          {ACTIONABLE.includes(current) && (
            <div style={{ marginTop: 10 }}>
              {requiredTypes.length > 0 && (
                <select
                  aria-label="Document type"
                  value={selectedType}
                  onChange={(e) => setDocType(e.target.value)}
                  style={{ marginRight: 8 }}
                >
                  {[...requiredTypes, 'supporting_document'].map((t) => (
                    <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              )}
              <label className="btn sm primary" style={{ cursor: 'pointer' }}>
                {IC.upload} Attach documents
                <input
                  type="file"
                  multiple
                  accept=".pdf,.png,.jpg,.jpeg,.csv,application/pdf,image/png,image/jpeg,text/csv"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    e.target.value = ''; // allow re-selecting the same file after a failed upload
                    if (!files.length) return;
                    if (files.length > 10) return actions.toast('Select at most 10 files per upload.');
                    const tooBig = files.find((f) => f.size > 10 * 1024 * 1024);
                    if (tooBig) return actions.toast(`"${tooBig.name}" is larger than 10 MB.`);
                    try {
                      await actions.uploadServiceRequestDocs(record.id, files, selectedType);
                      setDocType('');
                      actions.toast('Documents uploaded');
                      reload();
                    } catch (err) {
                      actions.toast(err.message || 'Upload failed');
                    }
                  }}
                />
              </label>
              <button
                className="btn sm"
                style={{ marginLeft: 8 }}
                onClick={async () => {
                  try {
                    await actions.submitServiceRequest(record.id);
                    actions.toast('Request submitted to the AI workflow');
                    reload();
                  } catch (err) {
                    actions.toast(err.message || 'Submit failed');
                  }
                }}
              >
                {current === 'FAILED' ? 'Retry request' : 'Submit request'}
              </button>
            </div>
          )}
          {CANCELLABLE.includes(current) && (
            <div style={{ marginTop: 10 }}>
              <button className="btn sm ghost" onClick={cancelRequest}>Cancel request</button>
            </div>
          )}
        </Section>
      </div>

      {!execution && ACTIONABLE.includes(current) && (
        <div className="banner info">No execution started yet — upload the required documents, then submit the request.</div>
      )}

      {execution && (
        <Section
          title="AI execution progress"
          sub={`${execution.serviceType || 'service'} workflow · ${execution.steps?.length || 0} step(s)`}
        >
          {(execution.steps || []).map((step) => (
            <div key={step.stepId} className="flex" style={{ justifyContent: 'space-between', alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid var(--line, #e5e7eb)' }}>
              <div style={{ maxWidth: '75%' }}>
                <b style={{ fontSize: 13.5 }}>{step.label}</b>
                <div className="cellsub">{step.summary}</div>
                {step.warnings?.length > 0 && (
                  <div className="cellsub" style={{ color: '#b45309' }}>⚠ {step.warnings.join(' · ')}</div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className="chip">{step.agent}</span>
                <span className={`badge ${step.status === 'completed' ? 'b-uploaded' : step.status === 'awaiting_decision' ? 'b-pending' : step.status === 'rejected' || step.status === 'failed' ? 'b-invalid' : ''}`}>
                  {step.status}
                </span>
              </div>
            </div>
          ))}
          {execution.pendingDecision && (
            <div className="err-box show" style={{ marginTop: 10 }}>
              ⚠ <b>{execution.pendingDecision.title}</b>
              <div>{execution.pendingDecision.message}</div>
              <div className="cellsub">
                Awaiting {execution.pendingDecision.code === 'approval' ? 'staff approval' : 'your response'}
              </div>
              {execution.pendingDecision.code === 'clarification' && current === 'DOCUMENT_PENDING' && (
                <div style={{ marginTop: 8 }}>
                  <div className="cellsub">Attach the missing files above and submit again, or continue with the gaps recorded.</div>
                  <PendingDecisionActions
                    requestId={record.id}
                    decision={execution.pendingDecision}
                    onDone={reload}
                  />
                </div>
              )}
            </div>
          )}
          {record.requestMetadata?.pendingInformation?.length > 0 && !execution.pendingDecision && (
            <div className="err-box show" style={{ marginTop: 10 }}>
              ⚠ <b>Information requested</b>
              <div>{record.requestMetadata.pendingInformationMessage || 'Please provide the missing items from your portal.'}</div>
            </div>
          )}
          {(execution.deliverables || []).length > 0 && (
            <div style={{ marginTop: 10 }}>
              <b style={{ fontSize: 13 }}>Engine deliverables</b>
              <div className="table-wrap" style={{ marginTop: 6 }}>
                <table>
                  <thead><tr><th>Artifact</th><th>Type</th><th>Audit hash</th><th>Generated</th></tr></thead>
                  <tbody>
                    {execution.deliverables.map((d) => (
                      <tr key={d.deliverableId}>
                        <td>{d.name}</td>
                        <td><span className="chip">{d.contentType}</span></td>
                        <td className="cellsub">{String(d.auditHash || '').slice(0, 16)}…</td>
                        <td>{fmtDT(d.generatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {execution.verification && (
            <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
              Verification: {execution.verification.passed ? '✅ passed' : '❌ failed'} —{' '}
              {(execution.verification.checks || []).map((c) => `${c.check}: ${c.passed ? 'ok' : 'FAILED'}`).join(' · ')}
            </p>
          )}
        </Section>
      )}

      <Section title="Deliverable" sub="released after expert sign-off and quality check">
        {deliverable ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <b style={{ fontSize: 14 }}>{deliverable.title || 'Engagement deliverable'}</b>
              <StatusBadge value={deliverable.expertSignOff?.status || 'ready'} />
            </div>
            <p className="muted" style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{deliverable.summary || deliverable.content || ''}</p>
            <div>
              <button className="btn primary" onClick={() => actions.downloadDeliverablePdf(record.id).catch((e) => actions.toast(e.message || 'Download failed'))}>
                {IC.download || IC.file} Download PDF
              </button>
            </div>
          </div>
        ) : (
          <Empty>No deliverable released yet — it appears here once the department completes the engagement.</Empty>
        )}
      </Section>
    </Page>
  );
}
