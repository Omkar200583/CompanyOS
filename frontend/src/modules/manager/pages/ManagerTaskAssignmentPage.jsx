import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, Field, Loading, Toolbar, SearchInput, StatusBadge } from '../../../shared/components/ui.jsx';
import { matchesQuery } from '../../../shared/utilities/nav.js';
import { useManagerRequests, useTeam } from '../hooks/useManagerOps.js';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/**
 * MANAGER → Task Assignment: create department work for a client through the
 * real POST /service-requests contract (the same one the client portal uses).
 * Assignment to individual employees happens via the workbench once the
 * workflow routes the engagement — there is no direct assignment endpoint in
 * the provided backend contract, and none is invented here.
 */
export default function ManagerTaskAssignmentPage() {
  const { actions } = useStore();
  const navigate = useNavigate();
  const { items: requests } = useManagerRequests();
  const { items: team } = useTeam();
  const [form, setForm] = useState({ clientCompanyId: '', title: '', description: '', requestedDomain: 'ACCOUNTING' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const open = requests.filter((r) => isOpenStatus(r.processingStatus));

  async function submit(e) {
    e.preventDefault();
    if (!form.title.trim()) return setErr('Give the assignment a clear title.');
    setBusy(true);
    setErr('');
    try {
      const created = await actions.createServiceRequest({
        clientCompanyId: form.clientCompanyId || undefined,
        serviceId: form.serviceId,
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        requestedDomain: form.requestedDomain,
      });
      actions.toast('Assignment created — it now flows through the AI workflow');
      const id = created.serviceRequest?.id;
      if (id) navigate('/manager/service-requests');
    } catch (e2) {
      setErr(e2.message || 'Assignment failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title="Task Assignment"
      subtitle="Create department work for a client and monitor what is already in flight. The AI workflow routes each engagement to the right department and expert queue."
    >
      <div className="grid g-2">
        <Section title="New assignment" sub="POST /service-requests">
          <form onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
            {err && <div className="err-box show">⚠ {err}</div>}
            <Field label="Title">
              <input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="e.g. March GST filings — Acme" />
            </Field>
            <Field label="Department">
              <select value={form.requestedDomain} onChange={(e) => setForm((f) => ({ ...f, requestedDomain: e.target.value }))}>
                {['ACCOUNTING', 'TAX', 'GST_COMPLIANCE', 'PAYROLL_HR', 'INSURANCE', 'RECRUITMENT', 'CUSTOMER_SUPPORT', 'VENDOR_MANAGEMENT', 'FINANCIAL_ADVISORY', 'CLIENT_MANAGEMENT'].map((d) => (
                  <option key={d} value={d}>{d.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </Field>
            <Field label="Scope / notes">
              <textarea rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </Field>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create assignment'}</button>
            <p className="muted" style={{ fontSize: 12 }}>
              Team members: {team.filter((u) => ['accountant', 'reviewer', 'EXPERT_REVIEWER'].includes(u.role)).length} executor(s) visible. The
              workflow assigns sign-offs through the workbench — no manual employee-to-task endpoint exists in the
              backend contract.
            </p>
          </form>
        </Section>

        <Section title="Assignments in flight" sub={`${open.length} open`}>
          <Toolbar>
            <SearchInput value="" onChange={() => {}} placeholder="Filter below" label="filter" />
          </Toolbar>
          {open.length ? (
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Engagement</th><th>Department</th><th>Status</th><th>SLA due</th><th></th></tr></thead>
                <tbody>
                  {open.slice(0, 12).map((r) => (
                    <tr key={r.id}>
                      <td><span className="cellmain">{r.title}</span></td>
                      <td><span className="chip">{r.requestedDomain}</span></td>
                      <td><StatusBadge value={r.processingStatus} /></td>
                      <td>{fmtDT(r.slaDueAt)}</td>
                      <td><Link className="btn sm ghost" to="/manager/service-requests">Track</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Loading />}
          {!open.length && <Empty>No open assignments.</Empty>}
        </Section>
      </div>
    </Page>
  );
}
