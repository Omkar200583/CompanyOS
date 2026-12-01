import React from 'react';
import { Link } from 'react-router-dom';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatusBadge } from '../../../shared/components/ui.jsx';
import { useDepartmentCases } from '../../admin/hooks/useAdminOps.js';
import { isOpenStatus } from '../../../shared/utilities/jobStatus.js';

/** EMPLOYEE → Projects: department case portfolios worked as projects. */
export default function EmployeeProjectsPage() {
  const { items: cases, error, loading, reload } = useDepartmentCases();
  const { state } = useStore();
  const requests = state.serviceRequests || [];

  const byDomain = requests.reduce((acc, r) => {
    const d = r.requestedDomain || 'GENERAL';
    acc[d] = acc[d] || { open: 0, done: 0, latest: null };
    if (r.processingStatus === 'COMPLETED') acc[d].done += 1;
    else if (isOpenStatus(r.processingStatus)) acc[d].open += 1;
    if (!acc[d].latest || new Date(r.createdAt) > new Date(acc[d].latest)) acc[d].latest = r.createdAt;
    return acc;
  }, {});

  return (
    <Page
      title="Projects"
      subtitle="Your department's portfolio: live department cases (/departments) and engagement counts per vertical."
      actions={<button className="btn ghost" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Engagement portfolio by department" sub="computed from live /service-requests">
        {Object.keys(byDomain).length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Department</th><th className="num">Open</th><th className="num">Completed</th><th>Latest</th></tr></thead>
              <tbody>
                {Object.entries(byDomain).map(([d, v]) => (
                  <tr key={d}>
                    <td><span className="cellmain">{d}</span></td>
                    <td className="num">{v.open}</td>
                    <td className="num">{v.done}</td>
                    <td>{fmtDT(v.latest)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No engagements yet.</Empty>}
      </Section>

      <Section title="Department cases" sub="live /departments — case records the firm tracks">
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !cases.length ? (
          <Empty>Loading cases…</Empty>
        ) : cases.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Case</th><th>Department</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>
                {cases.slice(0, 30).map((c, i) => (
                  <tr key={c.id || c._id || i}>
                    <td><span className="cellmain">{c.title || c.name || c.caseId || 'Case'}</span></td>
                    <td><span className="chip">{c.department || c.serviceDomain || '—'}</span></td>
                    <td><StatusBadge value={c.status || c.processingStatus} /></td>
                    <td>{fmtDT(c.updatedAt || c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No department cases recorded.</Empty>}
        <div style={{ marginTop: 10 }}>
          <Link className="btn sm ghost" to="/employee/department">Open department workspace →</Link>
        </div>
      </Section>
    </Page>
  );
}
