import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { StatCard, Empty, ErrBox } from '../../components.jsx';
import { fmtDT, money0 } from '../../format.js';
import { useStore } from '../../store.jsx';
import { useRazorpayCheckout, usePaymentsHistory } from '../../hooks/usePayments.js';
import { CheckoutPanel, PaymentsHistoryView } from '../../components/payments/PaymentComponents.jsx';
import { isOpenStatus } from '../../shared/utilities/jobStatus.js';

/**
 * CUSTOMER workspace — everything a client company sees: services, requests,
 * payments/invoices, documents, notifications and support. All data comes
 * from the store's live client-portal actions; payments from `/payments`.
 */
const REQ_BADGE = {
  DRAFT: 'b-uploaded',
  DOCS_PENDING: 'b-pending_approval',
  IN_PROGRESS: 'b-processing',
  AWAITING_EXPERT: 'b-pending_approval',
  COMPLETED: 'b-completed',
  REJECTED: 'b-invalid', FAILED: 'b-invalid',
};

export default function CustomerWorkspace() {
  const { state, actions } = useStore();
  const navigate = useNavigate();
  const checkoutCtl = useRazorpayCheckout({
    onSuccess: () => {
      actions.toast('Payment verified — invoice is available in Payments.');
      payHistory.reload();
    },
    onFail: (d) => actions.toast((d && d.message) || 'Payment was not completed.'),
  });
  const payHistory = usePaymentsHistory();
  const [tab, setTab] = useState('overview');
  const [buyService, setBuyService] = useState(null);

  useEffect(() => {
    actions.loadClientPortalData();
    actions.loadNotifications();
    payHistory.reload();
  }, []);

  const catalog = state.serviceCatalog || [];
  const subscriptions = state.clientSubscriptions || [];
  const requests = state.serviceRequests || [];
  const notifications = (state.notifications || []).slice(0, 6);
  const openReqs = requests.filter((r) => isOpenStatus(r.processingStatus));
  const dueInvoices = (state.billingLedger || []).length;

  const TABS = [
    ['overview', 'Overview'],
    ['services', 'Services'],
    ['requests', 'My requests'],
    ['payments', 'Payments & invoices'],
    ['documents', 'Documents'],
    ['support', 'Support'],
  ];

  return (
    <div className="view active">
      <div className="view-body" style={{ display: 'grid', gap: 18 }}>
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Customer workspace</h2>
            <p className="sub" style={{ margin: '4px 0 0' }}>
              {state.company ? state.company.name : 'Your company'} · {catalog.length} services · {subscriptions.length} active plan{subscriptions.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="tabs">
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
        </div>

        {tab === 'overview' && (
          <>
            <div className="grid g-stats">
              <StatCard icon={IC.briefcase} icBg="var(--primary-soft)" icColor="var(--primary)" val={subscriptions.length} label="Active subscriptions" />
              <StatCard icon={IC.inbox} icBg="var(--warning-soft)" icColor="var(--warning)" val={openReqs.length} label="Open requests" />
              <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={requests.filter((r) => r.processingStatus === 'COMPLETED').length} label="Completed engagements" />
              <StatCard icon={IC.receipt || IC.card} icBg="var(--secondary-soft)" icColor="var(--secondary)" val={dueInvoices} label="Billing entries" />
              <StatCard icon={IC.bell || IC.chat} icBg="var(--primary-soft)" icColor="var(--primary)" val={state.unreadNotifications || 0} label="Unread alerts" />
            </div>
            <div className="grid g-2">
              <div className="card">
                <div className="card-h"><h2>Active subscriptions</h2></div>
                <div className="card-b">
                  {subscriptions.length ? subscriptions.map((s) => (
                    <div key={s.id} className="flex" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                      <span className="cellmain">{s.serviceName || s.serviceId}</span>
                      <span className={`badge ${s.status === 'active' ? 'b-approved' : 'b-uploaded'}`}>{s.status}</span>
                    </div>
                  )) : <Empty>No subscriptions yet — browse Services.</Empty>}
                </div>
              </div>
              <div className="card">
                <div className="card-h"><h2>Latest notifications</h2>
                  <span className="right"><button className="btn sm ghost" onClick={() => navigate('/user/notifications')}>All →</button></span>
                </div>
                <div className="card-b">
                  {notifications.length ? notifications.map((n) => (
                    <div key={n.id} style={{ padding: '6px 0' }}>
                      <b style={{ fontSize: 13 }}>{n.title}</b>
                      <div className="cellsub">{fmtDT(n.createdAt)}</div>
                    </div>
                  )) : <Empty>No notifications.</Empty>}
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'services' && (
          <div className="card">
            <div className="card-h"><h2>Service marketplace</h2>
              <span className="sub">purchase runs through Razorpay with backend verification</span>
            </div>
            <div className="card-b" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
              {catalog.length ? catalog.map((svc) => {
                const subscribed = subscriptions.some((s) => s.serviceId === svc.id && ['active', 'trialing'].includes(s.status));
                return (
                  <div key={svc.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 14, display: 'grid', gap: 8 }}>
                    <div className="flex" style={{ justifyContent: 'space-between' }}>
                      <span className="chip">{svc.serviceDomain}</span>
                      <small>SLA {svc.slaHours}h</small>
                    </div>
                    <b>{svc.name}</b>
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{svc.description}</p>
                    <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <b>{svc.monthlyPricePaise ? money0(svc.monthlyPricePaise / 100) + ' / mo' : 'Custom'}</b>
                      <span className="flex" style={{ gap: 6 }}>
                        <button className="btn sm" onClick={() => navigate('/user/requests')}>Request</button>
                        {!subscribed && svc.monthlyPricePaise ? (
                          <button className="btn primary sm" onClick={() => setBuyService(svc)}>Buy</button>
                        ) : subscribed ? <span className="badge b-approved">Active</span> : null}
                      </span>
                    </div>
                  </div>
                );
              }) : <Empty>Service catalog is not reachable right now. Check the backend connection in Settings.</Empty>}
            </div>
          </div>
        )}

        {buyService && (
          <CheckoutPanel
            service={buyService}
            profile={{ name: state.user?.name, email: state.user?.email }}
            checkoutCtl={checkoutCtl}
            onPaid={() => payHistory.reload()}
          />
        )}

        {tab === 'requests' && (
          <div className="card">
            <div className="card-h"><h2>My service requests</h2>
              <span className="right"><button className="btn sm primary" onClick={() => navigate('/user/requests')}>{IC.zap} New request</button></span>
            </div>
            <div className="card-b">
              {requests.length ? (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Title</th><th>Domain</th><th>Status</th><th>Documents</th><th>SLA due</th><th></th></tr></thead>
                    <tbody>
                      {requests.map((sr) => (
                        <tr key={sr.id}>
                          <td><span className="cellmain">{sr.title}</span></td>
                          <td><span className="chip">{sr.requestedDomain}</span></td>
                          <td><span className={`badge ${REQ_BADGE[sr.processingStatus] || 'b-uploaded'}`}>{sr.processingStatus}</span></td>
                          <td>{(sr.inputDocuments || []).length} file(s)</td>
                          <td>{fmtDT(sr.slaDueAt)}</td>
                          <td><button className="btn sm ghost" onClick={() => navigate('/user/requests')}>Track</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Empty>No requests yet. Start one from the portal or Services tab.</Empty>}
            </div>
          </div>
        )}

        {tab === 'payments' && (
          <PaymentsHistoryView
            history={payHistory}
            onRefresh={(status) => payHistory.reload(status)}
          />
        )}

        {tab === 'documents' && (
          <div className="card">
            <div className="card-h"><h2>Documents vault</h2></div>
            <div className="card-b" style={{ display: 'grid', gap: 8 }}>
              {requests.flatMap((sr) => (sr.inputDocuments || []).map((d) => (
                <div key={d.documentId} className="flex" style={{ justifyContent: 'space-between', gap: 10 }}>
                  <span><b style={{ fontSize: 13 }}>{d.originalName}</b> <span className="cellsub"> · {sr.title}</span></span>
                  <span className="chip">{d.documentType || 'client-doc'}</span>
                </div>
              )))}
              {!requests.some((sr) => (sr.inputDocuments || []).length) && (
                <Empty>No documents uploaded yet — attach files when creating a service request.</Empty>
              )}
            </div>
          </div>
        )}

        {tab === 'support' && (
          <div className="grid g-2">
            <div className="card">
              <div className="card-h"><h2>Support & SLA</h2></div>
              <div className="card-b">
                <p style={{ marginTop: 0, fontSize: 13.5 }}>
                  Raise escalations for blocked engagements, SLA breaches or compliance questions. Firm staff receive
                  them in the escalation queue and resolution notes flow back to you.
                </p>
                <button className="btn primary" onClick={() => navigate('/user/requests')}>Open client portal (escalations)</button>
              </div>
            </div>
            <div className="card">
              <div className="card-h"><h2>AI assistant</h2></div>
              <div className="card-b">
                <p style={{ marginTop: 0, fontSize: 13.5 }}>
                  The floating CompanyOS assistant answers service, request and payment questions and can navigate you
                  to the right screen. It is connected to the backend AI workflow and falls back to your workspace
                  data when the AI route is offline.
                </p>
                <button className="btn" onClick={() => navigate('/employee/submissions')}>Open full-page assistant</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
