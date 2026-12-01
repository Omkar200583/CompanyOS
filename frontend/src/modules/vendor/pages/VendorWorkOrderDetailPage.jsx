import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { Page, Section, Empty, Field, StatusBadge } from '../../../shared/components/ui.jsx';
import { useStore } from '../../../store.jsx';
import { vendorApi } from '../services/vendor.api.js';
import { useVendorAccount } from '../hooks/useVendorOps.js';

/** VENDOR → Work Order Details: full record + deliverable submission. */
export default function VendorWorkOrderDetailPage() {
  const { workOrderId } = useParams();
  const { actions } = useStore();
  const acct = useVendorAccount();
  const record = (acct.assignments.items || []).find((a) => (a.id || a._id) === workOrderId);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  if (!record) {
    return (
      <Page title="Work order not found">
        <Empty>This work order is not among your authorized records. <Link to="/vendor/work-orders">Back to work orders</Link>.</Empty>
      </Page>
    );
  }

  async function submit(e) {
    e.preventDefault();
    if (!summary.trim()) return setErr('Describe what was delivered.');
    setBusy(true);
    setErr('');
    try {
      await vendorApi.submitDeliverable(workOrderId, { summary: summary.trim() });
      actions.toast('Deliverable submitted to the firm');
      setSummary('');
      acct.deliverables.reload();
    } catch (e2) {
      setErr(e2.message || 'Submission failed — POST /vendor/assignments/:id/deliverable is a documented backend dependency.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title={record.title || record.taskName || 'Work order'}
      subtitle={`${record.department || record.serviceDomain || 'General'} · due ${fmtDT(record.dueAt || record.slaDueAt)}`}
      actions={<Link className="btn ghost" to="/vendor/work-orders">← All work orders</Link>}
    >
      <div className="grid g-2">
        <Section title="Work order" sub="assigned scope">
          <div style={{ display: 'grid', gap: 8, fontSize: 13.5 }}>
            <div><b>Status:</b> <StatusBadge value={record.status || record.processingStatus || 'open'} /></div>
            <div><b>Department:</b> <span className="chip">{record.department || record.serviceDomain || '—'}</span></div>
            <div><b>Due:</b> {fmtDT(record.dueAt || record.slaDueAt)}</div>
            <div><b>Instructions:</b> <span className="cellsub">{record.instructions || record.description || '—'}</span></div>
          </div>
        </Section>

        <Section title="Submit deliverable" sub="POST /vendor/assignments/:id/deliverable">
          <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
            {err && <div className="err-box show">⚠ {err}</div>}
            <Field label="Delivery summary">
              <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What was delivered, quantities, references…" />
            </Field>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit deliverable'}</button>
          </form>
          <div style={{ marginTop: 10 }}>
            <Link className="btn sm ghost" to="/vendor/deliverables">View submitted deliverables →</Link>
          </div>
        </Section>
      </div>
    </Page>
  );
}
