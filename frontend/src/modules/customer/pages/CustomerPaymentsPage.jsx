import React from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../../../shared/components/ui.jsx';
import { usePaymentsHistory } from '../../../hooks/usePayments.js';
import { PaymentsHistoryView } from '../../../components/payments/PaymentComponents.jsx';

/** CUSTOMER → Payment History: backend-verified payments, refunds, invoices. */
export default function CustomerPaymentsPage() {
  const payHistory = usePaymentsHistory();

  return (
    <Page
      title="Payments"
      subtitle="Your payment history as recorded by the backend after server-side signature verification — including refunds and downloadable invoices."
      actions={<Link className="btn primary" to="/user/checkout">New payment</Link>}
    >
      <PaymentsHistoryView
        history={payHistory}
        onRefresh={(status) => payHistory.reload(status)}
      />
    </Page>
  );
}
