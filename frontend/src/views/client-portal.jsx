import React, { useState, useEffect } from 'react';
import { useStore } from '../store.jsx';
import { getToken, getBaseUrl } from '../api.js';
import { ClientPhase3View } from '../components/phase3/ClientPhase3View.tsx';
import { money0, fmtD, fmtDT } from '../format.js';

const STATUS_BADGE = {
  DRAFT: 'b-uploaded',
  DOCS_PENDING: 'b-pending_approval',
  IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval',
  COMPLETED: 'b-approved',
  REJECTED: 'b-invalid', FAILED: 'b-invalid',
};

export function ClientPortalView() {
  const { state, actions } = useStore();
  const [selectedService, setSelectedService] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [activeDeliverable, setActiveDeliverable] = useState(null);
  const [activeTracker, setActiveTracker] = useState(null);

  useEffect(() => {
    actions.loadClientPortalData();
  }, []);

  const catalog = state.serviceCatalog || [];
  const subscriptions = state.clientSubscriptions || [];
  const requests = state.serviceRequests || [];

  const handleSubscribe = async (svc) => {
    try {
      await actions.subscribeService({ serviceId: svc.id, billingCycle: 'monthly' });
      actions.toast(`Subscribed to ${svc.name}`);
    } catch (err) {
      actions.toast(err.message || 'Subscription failed');
    }
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (!selectedService || !title.trim()) return;
    setSubmitting(true);
    try {
      const created = await actions.createServiceRequest({
        serviceId: selectedService.id,
        title: title.trim(),
        description: description.trim() || null,
      });
      const reqId = created.serviceRequest?.id;
      if (reqId && files.length > 0) {
        await actions.uploadServiceRequestDocs(reqId, files);
      }
      if (reqId) {
        await actions.submitServiceRequest(reqId);
      }
      setTitle('');
      setDescription('');
      setFiles([]);
      setSelectedService(null);
      actions.toast('Service request submitted to AI Firm workflow');
    } catch (err) {
      actions.toast(err.message || 'Failed to submit service request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInspectRequest = async (sr) => {
    try {
      const st = await actions.getServiceRequestStatus(sr.id);
      setActiveTracker(st);
      if (sr.deliverableId) {
        const del = await actions.getServiceRequestDeliverable(sr.id);
        setActiveDeliverable(del);
      } else {
        setActiveDeliverable(null);
      }
    } catch (err) {
      actions.toast(err.message || 'Unable to load request status');
    }
  };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Service Marketplace & Subscriptions</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              Active plans: <b>{subscriptions.length}</b> · Active service requests: <b>{requests.length}</b>
            </p>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {catalog.map((svc) => {
            const subscribed = subscriptions.some((s) => s.serviceId === svc.id && ['active', 'trialing'].includes(s.status));
            return (
              <div key={svc.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 14, background: 'var(--surface)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="chip">{svc.serviceDomain}</span>
                  <small>SLA: {svc.slaHours}h</small>
                </div>
                <h3 style={{ margin: '8px 0 4px', fontSize: 15 }}>{svc.name}</h3>
                <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--muted)' }}>{svc.description}</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                  <b>{money0((svc.monthlyPricePaise || 0) / 100)} / mo</b>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {!subscribed && (
                      <button className="btn sm" onClick={() => handleSubscribe(svc)}>
                        Subscribe
                      </button>
                    )}
                    <button className="btn primary sm" onClick={() => setSelectedService(svc)}>
                      New Request
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {selectedService && (
        <form className="card" onSubmit={handleCreateRequest}>
          <h3 style={{ marginTop: 0 }}>Submit Service Request — {selectedService.name}</h3>
          <div style={{ display: 'grid', gap: 10, maxWidth: 640 }}>
            <label>
              <div>Engagement Title</div>
              <input
                className="input"
                required
                placeholder="e.g., Monthly GSTR-2B Reconciliation & Return Filing"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              <div>Notes / Scope</div>
              <textarea
                className="input"
                rows={3}
                placeholder="Period, entity notes, or special instructions"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <label>
              <div>Client Document Vault Upload (PDF, PNG, JPG, CSV)</div>
              <input
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.csv"
                onChange={(e) => setFiles(Array.from(e.target.files || []))}
              />
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn primary" type="submit" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Create & Run Workflow'}
              </button>
              <button className="btn" type="button" onClick={() => setSelectedService(null)}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Service Request Lifecycle & Deliverables</h3>
        {requests.length === 0 ? (
          <p className="sub">No service requests yet. Select a service above to initiate your first engagement.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Domain</th>
                <th>Status</th>
                <th>Documents</th>
                <th>SLA Due</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((sr) => (
                <tr key={sr.id}>
                  <td><b>{sr.title}</b></td>
                  <td>{sr.requestedDomain}</td>
                  <td><span className={`badge ${STATUS_BADGE[sr.processingStatus] || 'b-uploaded'}`}>{sr.processingStatus}</span></td>
                  <td>{(sr.inputDocuments || []).length} file(s)</td>
                  <td>{fmtDT(sr.slaDueAt)}</td>
                  <td>
                    <button className="btn sm" onClick={() => handleInspectRequest(sr)}>
                      Track & Deliverable
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {activeTracker && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Lifecycle Stage Tracker</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            {(activeTracker.stages || []).map((st) => (
              <span key={st.key} className={`badge ${st.done ? 'b-approved' : 'b-uploaded'}`}>
                {st.done ? '✓ ' : '○ '}{st.label}
              </span>
            ))}
          </div>
          {activeDeliverable && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <h4 style={{ margin: '0 0 6px' }}>{activeDeliverable.title}</h4>
              <p style={{ margin: '0 0 8px' }}>{activeDeliverable.summary}</p>
              <small style={{ color: 'var(--muted)' }}>
                Audit SHA-256: <code>{activeDeliverable.auditHash}</code> · Delivery Status: <b>{activeDeliverable.deliveryStatus}</b>
              </small>
              {activeDeliverable.expertSignOff?.status === 'approved' && (
                <div style={{ marginTop: 10 }}>
                  <button
                    className="btn primary sm"
                    type="button"
                    onClick={() => actions.downloadDeliverablePdf(activeDeliverable.serviceRequestId).catch((e) => actions.toast(e.message))}
                  >
                    Download Signed-Off PDF
                  </button>
                </div>
              )}
              <small style={{ display: 'none' }}>
              </small>
            </div>
          )}
        </div>
      )}
      {['CLIENT_ADMIN', 'CLIENT_USER'].includes(state.user?.role) &&
        getToken() &&
        state.user?.companyId && (
          <ClientPhase3View
            token={getToken()}
            baseUrl={getBaseUrl()}
            clientCompanyId={String(state.user.companyId)}
          />
        )}
    </div>
  );
}
