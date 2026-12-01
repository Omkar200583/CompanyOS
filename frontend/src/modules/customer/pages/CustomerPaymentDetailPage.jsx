import React from 'react';
import { Link, useParams } from 'react-router-dom';
import IC from '../../../components.jsx';
import { money0, fmtDT } from '../../../format.js';
import { Page, Section, Empty, Loading, StatusBadge } from '../../../shared/components/ui.jsx';
import { usePaymentDetail } from '../hooks/useCustomerOps.js';
import { downloadInvoicePdf } from '../../../services/payments.service.js';

/** CUSTOMER → Payment Details: one verified payment with full transaction data. */
export default function CustomerPaymentDetailPage() {
  const { paymentId } = useParams();
  const { payment: p, error, loading } = usePaymentDetail(paymentId);

  return (
    <Page
      title="Payment details"
      subtitle={p ? `Payment ${p.razorpayPaymentId || p.id}` : 'Transaction record'}
      actions={<Link className="btn ghost" to="/user/payments">← All payments</Link>}
    >
      {loading && !p ? (
        <Section title="Loading"><Loading /></Section>
      ) : error && !p ? (
        <Section title="Unavailable">
          <div className="err-box show">⚠ {error} — the /payments module is served by the backend.</div>
        </Section>
      ) : p ? (
        <>
          <Section title="Transaction" sub={`recorded ${fmtDT(p.createdAt)}`}>
            <div className="co-kpis">
              <div className="co-kpi"><b>{money0((p.amountPaise || 0) / 100)}</b><small>Amount ({p.currency || 'INR'})</small></div>
              <div className="co-kpi"><b><StatusBadge value={p.status} /></b><small>Status — success only after backend verification</small></div>
              <div className="co-kpi"><b><code>{p.method || '—'}</code></b><small>Method</small></div>
              <div className="co-kpi"><b>{p.purpose === 'SUBSCRIPTION' ? 'Subscription' : p.purpose === 'LEDGER_INVOICE' ? 'Ledger invoice' : p.purpose || 'Service'}</b><small>Purpose</small></div>
            </div>
          </Section>
          <Section title="Razorpay references" sub="server-recorded identifiers">
            <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
              <div><b>Order ID:</b> <code>{p.razorpayOrderId || p.orderId || '—'}</code></div>
              <div><b>Payment ID:</b> <code>{p.razorpayPaymentId || p.id || '—'}</code></div>
              {p.invoiceNumber && <div><b>Invoice:</b> <code>{p.invoiceNumber}</code></div>}
              {p.refundStatus && <div><b>Refund status:</b> <span className="chip">{p.refundStatus}</span>{p.refundReason ? ` — ${p.refundReason}` : ''}</div>}
            </div>
            {(p.status === 'verified' || p.status === 'paid') && (
              <div style={{ marginTop: 12 }}>
                <button className="btn primary" onClick={() => downloadInvoicePdf(p.id || p.razorpayPaymentId).catch((e) => window.alert(e.message || 'Download failed'))}>
                  {IC.download || IC.file} Download invoice PDF
                </button>
              </div>
            )}
          </Section>
        </>
      ) : (
        <Page title="Payment not found"><Empty>This payment is not in your history.</Empty></Page>
      )}
    </Page>
  );
}
