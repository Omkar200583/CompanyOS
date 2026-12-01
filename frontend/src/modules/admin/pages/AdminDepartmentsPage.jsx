import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import IC from '../../../components.jsx';
import { fmtDT } from '../../../format.js';
import { useStore } from '../../../store.jsx';
import { Page, Section, StatusBadge, Empty, Loading } from '../../../shared/components/ui.jsx';
import { DEPARTMENTS, departmentLabel } from '../../../services/departments.service.js';
import { useDepartmentCases } from '../hooks/useAdminOps.js';

/** Admin → Department Management: the ten verticals and their live cases. */
export default function AdminDepartmentsPage() {
  const [dept, setDept] = useState('');
  const { items: cases, error, loading, reload } = useDepartmentCases(dept || undefined);
  const { state } = useStore();
  const catalog = state.serviceCatalog || [];

  return (
    <Page
      title="Department Management"
      subtitle="The ten CompanyOS service departments, their live catalog coverage and department case workflows."
      actions={<Link className="btn ghost" to="/admin/services">Service catalog →</Link>}
    >
      <Section title="Departments" sub="catalog services per vertical">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 10 }}>
          {DEPARTMENTS.map((d) => {
            const n = catalog.filter((s) => (s.serviceDomain || '').toUpperCase() === d.code).length;
            return (
              <div key={d.code} className="co-dept-card" style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 13, display: 'grid', gap: 6 }}>
                <b style={{ fontSize: 13.5 }}>{d.name}</b>
                <span className="cellsub">{d.blurb}</span>
                <div className="flex" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                  <span className="chip">{n} catalog service{n === 1 ? '' : 's'}</span>
                  <button className="btn sm ghost" onClick={() => setDept(d.code)}>{d.code === dept ? 'Viewing cases' : 'Cases'}</button>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title={dept ? `Cases — ${departmentLabel(dept)}` : 'Department cases'}
        sub="live /departments"
        right={
          <span className="co-actions-row">
            {dept && <button className="btn sm ghost" onClick={() => setDept('')}>All departments</button>}
            <button className="btn sm ghost" onClick={() => reload()}>Refresh</button>
          </span>
        }
      >
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !cases.length ? (
          <Loading />
        ) : cases.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Case</th><th>Department</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>
                {cases.slice(0, 50).map((c, i) => (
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
        ) : <Empty>No department cases recorded{dept ? ` for ${departmentLabel(dept)}` : ''}.</Empty>}
      </Section>
    </Page>
  );
}
