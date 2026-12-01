import React, { useState } from 'react';
import IC from '../../../components.jsx';
import { money0 } from '../../../format.js';
import { Page, Section, Empty, Field, DependencyNote } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';
import { vendorApi } from '../services/vendor.api.js';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Invoice Submission: raise invoices for completed work orders. */
export default function VendorInvoicesPage() {
  const { actions } = useStore();
  const acct = useVendorAccount();
  const workOrders = (acct.assignments.items || []).filter(
    (a) => ['COMPLETED', 'DONE'].includes(a.status || a.processingStatus),
  );
  const [form, setForm] = useState({ workOrderId: '', description: '', amountRupees: '', invoiceNumber: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e) {
    e.preventDefault();
    const amount = Number(form.amountRupees);
    if (!form.workOrderId) return setErr('Pick the work order this invoice belongs to.');
    if (!amount || amount <= 0) return setErr('Enter the invoice amount in rupees.');
    setBusy(true);
    setErr('');
    setOk('');
    try {
      await vendorApi.submitInvoice({
        workOrderId: form.workOrderId,
        invoiceNumber: form.invoiceNumber.trim() || undefined,
        description: form.description.trim() || undefined,
        amountPaise: Math.round(amount * 100),
      });
      setOk('Invoice submitted to the firm for payment processing.');
      setForm({ workOrderId: '', description: '', amountRupees: '', invoiceNumber: '' });
      acct.payments.reload();
    } catch (e2) {
      setErr(e2.message || 'Submission failed — POST /vendor/invoices is a documented backend dependency; nothing was recorded locally.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title="Invoice Submission"
      subtitle="Raise invoices against completed work orders. Amounts are validated server-side and recorded in the firm's payment run."
    >
      <Section title="New invoice" sub="POST /vendor/invoices">
        {err && <div className="err-box show">{IC.alert} {err}</div>}
        {ok && <div className="banner info">{IC.check} <div>{ok}</div></div>}
        <form onSubmit={submit} style={{ display: 'grid', gap: 10, maxWidth: 620 }}>
          <Field label="Work order">
            <select value={form.workOrderId} onChange={(e) => set('workOrderId', e.target.value)}>
              <option value="">Choose a completed work order…</option>
              {workOrders.map((a, i) => (
                <option key={a.id || a._id || i} value={a.id || a._id}>
                  {(a.title || a.taskName || 'Assignment') + (a.department ? ` — ${a.department}` : '')}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Your invoice number (optional)">
              <input value={form.invoiceNumber} onChange={(e) => set('invoiceNumber', e.target.value)} />
            </Field>
            <Field label="Amount (₹)">
              <input type="number" min="1" value={form.amountRupees} onChange={(e) => set('amountRupees', e.target.value)} />
            </Field>
          </div>
          <Field label="Description">
            <textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
          {form.amountRupees && <p className="muted" style={{ fontSize: 12 }}>Submitting: {money0(Number(form.amountRupees))}</p>}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit invoice'}</button>
        </form>
        {!workOrders.length && <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>No completed work orders to invoice yet.</p>}
      </Section>

      <DependencyNote>
        {IC.shield} Vendor invoicing runs on the backend's vendor routes. Until <code>/vendor/invoices</code> is deployed,
        submission returns the backend's real error — this screen never records an invoice locally or fakes a success.
      </DependencyNote>
    </Page>
  );
}
