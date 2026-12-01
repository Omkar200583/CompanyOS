import React, { useState } from 'react';
import IC, { ErrBox, Empty } from '../../components.jsx';
import { money0 } from '../../format.js';
import { RAZORPAY_KEY_ID, downloadInvoicePdf } from '../../services/payments.service.js';

/**
 * Service checkout panel — the customer-facing end of the Razorpay flow:
 * select billing cycle → backend order → Razorpay SDK → backend signature
 * verification → verified confirmation + invoice download.
 */
const STATE_LABEL = {
  idle: 'Ready',
  creating: 'Creating order on the backend…',
  checkout: 'Razorpay checkout open — complete your payment',
  verifying: 'Verifying signature on the backend…',
  verified: 'Payment verified',
  failed: 'Payment failed',
  cancelled: 'Checkout cancelled',
  'sdk-error': 'Checkout unavailable',
};

export function CheckoutPanel({ service, profile, onPaid, checkoutCtl }) {
  const { state, detail, checkout, isBusy } = checkoutCtl;
  const [cycle, setCycle] = useState('monthly');

  if (!service) return null;

  const pricePaise = cycle === 'annual' ? Math.round((service.monthlyPricePaise || 0) * 12 * 0.9) : service.monthlyPricePaise || 0;
  const oneTime = service.setupPricePaise || 0;
  const totalPaise = pricePaise + oneTime;

  const start = () =>
    checkout(
      {
        purpose: 'SERVICE_PURCHASE',
        serviceId: service.id,
        amountPaise: totalPaise,
        notes: { serviceName: service.name, billingCycle: cycle },
        description: service.name + ' (' + cycle + ')',
      },
      profile,
    );

  return (
    <div className="card">
      <div className="card-h">
        <h2>Checkout — {service.name}</h2>
        <span className="sub">Razorpay · order &amp; verification via backend</span>
      </div>
      <div className="card-b" style={{ display: 'grid', gap: 12 }}>
        {!RAZORPAY_KEY_ID && (
          <div className="banner err">
            {IC.alert}
            <div>
              <b>Razorpay key not configured.</b> Add the public key id <code>VITE_RAZORPAY_KEY_ID</code> to the
              frontend environment. The secret key must stay on the backend.
            </div>
          </div>
        )}

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10 }}>
          <div className="field">
            <label>Billing cycle</label>
            <select value={cycle} onChange={(e) => setCycle(e.target.value)} disabled={isBusy}>
              <option value="monthly">Monthly</option>
              <option value="annual">Annual (10% off)</option>
            </select>
          </div>
          <div className="field">
            <label>Subscription</label>
            <input readOnly value={money0((pricePaise || 0) / 100)} />
          </div>
          {oneTime > 0 && (
            <div className="field">
              <label>One-time setup</label>
              <input readOnly value={money0(oneTime / 100)} />
            </div>
          )}
          <div className="field">
            <label>Total payable</label>
            <input readOnly value={money0((totalPaise || 0) / 100)} style={{ fontWeight: 700 }} />
          </div>
        </div>

        <div className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={start} disabled={isBusy || !RAZORPAY_KEY_ID}>
            {IC.card || IC.zap} {isBusy ? STATE_LABEL[state] : 'Pay with Razorpay'}
          </button>
          {state !== 'idle' && <span className={`badge ${state === 'verified' ? 'b-approved' : ['failed', 'sdk-error'].includes(state) ? 'b-invalid' : 'b-uploaded'}`}>{STATE_LABEL[state]}</span>}
        </div>

        {state === 'verified' && detail && (
          <div className="banner info" style={{ borderLeftColor: 'var(--success)' }}>
            {IC.check}
            <div>
              <b>Payment verified by the backend.</b>{' '}
              {detail.razorpayPaymentId || detail.paymentId ? (
                <>
                  Transaction <code>{detail.razorpayPaymentId || detail.paymentId}</code>
                  {detail.amountPaise ? <> · {money0(detail.amountPaise / 100)}</> : null}
                </>
              ) : null}
              {detail.invoiceNumber ? <> · Invoice <b>{detail.invoiceNumber}</b></> : null}
              <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn sm"
                  onClick={() =>
                    downloadInvoicePdf(detail.id || detail.paymentId || detail.razorpayPaymentId).catch((e) =>
                      onPaid ? onPaid(e) : null,
                    )
                  }
                >
                  {IC.file} Download invoice
                </button>
              </div>
            </div>
          </div>
        )}
        {['failed', 'cancelled', 'sdk-error'].includes(state) && (
          <div className="banner err">
            {IC.alert}
            <div>
              <b>{STATE_LABEL[state]}.</b> {detail && detail.message ? detail.message : 'No money was confirmed as received — nothing is shown as paid.'}
            </div>
          </div>
        )}

        <p className="muted" style={{ fontSize: 11.5 }}>
          Orders are created and signatures verified server-side. This page only marks a payment successful after the
          backend confirms the Razorpay signature.
        </p>
      </div>
    </div>
  );
}

/** Payment history + transaction details + refund status (server-verified records only). */
export function PaymentsHistoryView({ history, onRefresh, onRefund }) {
  const { payments, error, loading } = history;
  const [statusFilter, setStatusFilter] = useState('');
  const [openId, setOpenId] = useState(null);

  const list = (payments || []).filter((p) => !statusFilter || p.status === statusFilter);

  return (
    <div className="card">
      <div className="card-h">
        <h2>Payment history</h2>
        <span className="right flex" style={{ gap: 8 }}>
          <select
            value={statusFilter}
            aria-label="Filter payments by status"
            onChange={(e) => {
              setStatusFilter(e.target.value);
              onRefresh(e.target.value || undefined);
            }}
          >
            <option value="">All statuses</option>
            <option value="verified">Verified</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially refunded</option>
          </select>
          <button className="btn sm ghost" onClick={() => onRefresh(statusFilter || undefined)}>
            {IC.refresh}
          </button>
        </span>
      </div>
      <div className="card-b">
        {error ? (
          <ErrBox e={{ code: 'PAYMENTS', message: error }} />
        ) : loading && !payments ? (
          <Empty>Loading payments…</Empty>
        ) : !list.length ? (
          <Empty>No payments recorded yet{statusFilter ? ' for this filter' : ''}.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Purpose</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Transaction</th>
                  <th>Refund</th>
                  <th>Invoice</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const id = p.id || p._id || p.razorpayPaymentId;
                  return (
                    <React.Fragment key={id}>
                      <tr className="rowlink" onClick={() => setOpenId(openId === id ? null : id)}>
                        <td><span className="cellmain">{(p.createdAt || p.paidAt || '').slice(0, 10) || '—'}</span></td>
                        <td>
                          <span className="cellmain">{p.purpose === 'SUBSCRIPTION' ? 'Subscription' : p.purpose === 'LEDGER_INVOICE' ? 'Ledger invoice' : p.purpose || 'Service'}</span>
                          {p.serviceName ? <span className="cellsub" style={{ display: 'block' }}>{p.serviceName}</span> : null}
                        </td>
                        <td className="num"><span className="cellmain">{money0((p.amountPaise || 0) / 100)}</span></td>
                        <td>
                          <span
                            className={`badge ${
                              p.status === 'verified' || p.status === 'paid'
                                ? 'b-approved'
                                : p.status === 'failed'
                                  ? 'b-invalid'
                                  : p.status === 'refunded' || p.status === 'partially_refunded'
                                    ? 'b-duplicate'
                                    : 'b-uploaded'
                            }`}
                          >
                            {p.status || 'pending'}
                          </span>
                        </td>
                        <td><code>{p.razorpayPaymentId || p.paymentId || '—'}</code></td>
                        <td>
                          {p.refundStatus ? <span className="chip">{p.refundStatus}</span> : <span className="muted">—</span>}
                        </td>
                        <td>
                          {p.invoiceNumber ? <code>{p.invoiceNumber}</code> : <span className="muted">—</span>}
                        </td>
                      </tr>
                      {openId === id && (
                        <tr>
                          <td colSpan="7" style={{ background: 'var(--primary-soft)' }}>
                            <div style={{ display: 'grid', gap: 6 }}>
                              <div><b>Order:</b> <code>{p.razorpayOrderId || p.orderId || '—'}</code></div>
                              <div><b>Method:</b> {p.method || '—'} · <b>Currency:</b> {p.currency || 'INR'}</div>
                              {p.refundAmountPaise ? (
                                <div><b>Refunded:</b> {money0(p.refundAmountPaise / 100)} {p.refundReason ? <>· {p.refundReason}</> : null}</div>
                              ) : null}
                              {p.notes && Object.keys(p.notes).length ? (
                                <div><b>Notes:</b> {Object.entries(p.notes).map(([k, v]) => `${k}: ${v}`).join(' · ')}</div>
                              ) : null}
                              {(p.status === 'verified' || p.status === 'paid') && (
                                <div className="flex" style={{ gap: 8 }}>
                                  <button
                                    className="btn sm"
                                    onClick={() => downloadInvoicePdf(id).catch(() => {})}
                                  >
                                    {IC.file} Download invoice PDF
                                  </button>
                                  {onRefund && (
                                    <button className="btn sm ghost" onClick={() => onRefund({ ...p, id })}>
                                      Request refund
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
