import React, { useState, useEffect } from 'react';
import { useStore } from '../store.jsx';
import { fmtDT } from '../format.js';

const SIGNOFF_BADGE = {
  pending: 'b-pending_approval',
  approved: 'b-approved',
  rejected: 'b-invalid',
};

export function ExpertWorkbenchView() {
  const { state, actions } = useStore();
  const [statusFilter, setStatusFilter] = useState('AWAITING_EXPERT');
  const [selectedId, setSelectedId] = useState(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    actions.loadWorkbenchQueue(statusFilter);
  }, [statusFilter]);

  const items = state.workbenchQueue || [];
  const selected = items.find((i) => i.serviceRequest.id === selectedId) || items[0] || null;

  const handleDecision = async (decision) => {
    if (!selected) return;
    if (!notes.trim()) {
      actions.toast('Please enter reviewer sign-off or revision notes before submitting');
      return;
    }
    setBusy(true);
    try {
      await actions.submitExpertDecision(selected.serviceRequest.id, {
        decision,
        notes: notes.trim(),
      });
      setNotes('');
      await actions.loadWorkbenchQueue(statusFilter);
      actions.toast(
        decision === 'approve'
          ? 'Deliverable signed off and released to client portal'
          : decision === 'request_revision'
          ? 'Revision requested from client with reviewer notes'
          : 'Deliverable rejected and revoked',
      );
    } catch (err) {
      actions.toast(err.message || 'Unable to record reviewer decision');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Expert Reviewer Workbench</h2>
          <p className="sub" style={{ margin: '4px 0 0' }}>
            Human-in-the-loop quality review, compliance verification, and cryptographic sign-off on AI-generated client deliverables
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {[
            ['AWAITING_EXPERT', 'Awaiting Sign-Off'],
            ['COMPLETED', 'Signed Off'],
            ['DOCS_PENDING', 'Revision Requested'],
            ['ALL', 'All Engagements'],
          ].map(([val, label]) => (
            <button
              key={val}
              className={`btn sm ${statusFilter === val ? 'primary' : ''}`}
              onClick={() => setStatusFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="card">
          <p className="sub" style={{ margin: 0 }}>
            No engagements in <b>{statusFilter}</b> queue.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) minmax(380px, 1.4fr)', gap: 16, alignItems: 'start' }}>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="table" style={{ margin: 0 }}>
              <thead>
                <tr>
                  <th>Engagement & Client</th>
                  <th>Domain</th>
                  <th>SLA Due</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const sr = item.serviceRequest;
                  const active = selected?.serviceRequest.id === sr.id;
                  const overdue = sr.slaDueAt && new Date(sr.slaDueAt).getTime() < Date.now() && sr.processingStatus !== 'COMPLETED';
                  return (
                    <tr
                      key={sr.id}
                      onClick={() => setSelectedId(sr.id)}
                      style={{
                        cursor: 'pointer',
                        background: active ? 'var(--bg-soft, rgba(0,0,0,0.04))' : 'transparent',
                      }}
                    >
                      <td>
                        <div><b>{sr.title}</b></div>
                        <small style={{ color: 'var(--muted)' }}>{item.clientCompany?.name}</small>
                      </td>
                      <td><span className="chip">{sr.requestedDomain}</span></td>
                      <td>
                        <span className={`badge ${overdue ? 'b-invalid' : 'b-uploaded'}`}>
                          {overdue ? 'OVERDUE · ' : ''}{fmtDT(sr.slaDueAt)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selected && (
            <div className="card" style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
                <div>
                  <h3 style={{ margin: 0 }}>{selected.serviceRequest.title}</h3>
                  <p className="sub" style={{ margin: '4px 0 0' }}>
                    Client: <b>{selected.clientCompany?.name}</b>
                    {selected.clientCompany?.gstin ? ` · GSTIN: ${selected.clientCompany.gstin}` : ''}
                  </p>
                </div>
                <span className={`badge ${SIGNOFF_BADGE[selected.deliverable?.expertSignOff?.status || 'pending']}`}>
                  {selected.deliverable?.deliveryStatus || selected.serviceRequest.processingStatus}
                </span>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Client Vault Documents ({selected.serviceRequest.inputDocuments.length})</div>
                {selected.serviceRequest.inputDocuments.length === 0 ? (
                  <small style={{ color: 'var(--muted)' }}>No input documents attached.</small>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                    {selected.serviceRequest.inputDocuments.map((doc) => (
                      <li key={doc.documentId}>
                        <b>{doc.originalName}</b> ({doc.documentType}) · SHA-256: <code>{doc.checksum.slice(0, 12)}…</code>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selected.deliverable && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>AI-Generated Deliverable Summary</div>
                  <p style={{ margin: '0 0 8px', fontSize: 13 }}>{selected.deliverable.summary}</p>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                    Report Audit SHA-256: <code>{selected.deliverable.auditHash}</code>
                  </div>
                  {selected.deliverable.domainAssessment?.calculatorTrace && (
                    <div
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: 10,
                        marginBottom: 10,
                        background: 'var(--bg-soft, rgba(0,0,0,0.02))',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong style={{ fontSize: 12 }}>
                          Deterministic Calculator Verification ({selected.deliverable.domainAssessment.calculatorTrace.calculatorId})
                        </strong>
                        <span className="chip">
                          {selected.deliverable.domainAssessment.requiresHumanSignOff ? 'Sign-Off Policy Triggered' : 'Auto-Pass Eligible'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 6 }}>
                        Calculator Hash: <code>{selected.deliverable.domainAssessment.calculatorTrace.auditHash}</code>
                      </div>
                      {Array.isArray(selected.deliverable.domainAssessment.signOffReasons) &&
                        selected.deliverable.domainAssessment.signOffReasons.length > 0 && (
                          <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 12 }}>
                            {selected.deliverable.domainAssessment.signOffReasons.map((reason, idx) => (
                              <li key={idx}>{reason}</li>
                            ))}
                          </ul>
                        )}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6, fontSize: 12 }}>
                        {Object.entries(selected.deliverable.domainAssessment.calculatorTrace.outputs || {})
                          .filter(([, v]) => typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean')
                          .slice(0, 8)
                          .map(([k, v]) => (
                            <div key={k} style={{ padding: '4px 6px', border: '1px solid var(--border)', borderRadius: 4 }}>
                              <div style={{ color: 'var(--muted)', fontSize: 11 }}>{k}</div>
                              <div><b>{String(v)}</b></div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                  {selected.deliverable.artifacts?.[0]?.content && (
                    <pre
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: 10,
                        fontSize: 12,
                        maxHeight: 220,
                        overflow: 'auto',
                        margin: 0,
                      }}
                    >
                      {typeof selected.deliverable.artifacts[0].content === 'string'
                        ? selected.deliverable.artifacts[0].content
                        : JSON.stringify(selected.deliverable.artifacts[0].content, null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {selected.deliverable?.expertSignOff?.signedOffAt && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, fontSize: 13 }}>
                  <b>Previous Review Decision:</b> {selected.deliverable.expertSignOff.status.toUpperCase()} on{' '}
                  {fmtDT(selected.deliverable.expertSignOff.signedOffAt)} — “{selected.deliverable.expertSignOff.notes}”
                </div>
              )}

              {selected.deliverable && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'grid', gap: 10 }}>
                  <label>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
                      Reviewer Authorization Notes (Required for Audit Trail)
                    </div>
                    <textarea
                      className="input"
                      rows={3}
                      placeholder="Document verification findings, statutory compliance checks, or revision instructions for the client..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => handleDecision('approve')}
                    >
                      Approve & Release Deliverable
                    </button>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => handleDecision('request_revision')}
                    >
                      Request Client Revision
                    </button>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => handleDecision('reject')}
                    >
                      Reject Deliverable
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

