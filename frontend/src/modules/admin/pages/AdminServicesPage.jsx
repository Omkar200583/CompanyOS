import React from 'react';
import { Page, Section, Empty, Loading, SearchInput, Toolbar } from '../../../shared/components/ui.jsx';
import { money0 } from '../../../format.js';
import { useState } from 'react';
import { DEPARTMENT_BY_CODE, departmentLabel } from '../../../services/departments.service.js';
import { useCatalog } from '../hooks/useAdminOps.js';

/** Admin → Service Management: the live service catalog. */
export default function AdminServicesPage() {
  const { items: services, error, loading, reload } = useCatalog();
  const [q, setQ] = useState('');
  const filtered = services.filter((s) =>
    !q || [s.name, s.description, s.serviceDomain].some((f) => String(f || '').toLowerCase().includes(q.toLowerCase())),
  );

  return (
    <Page
      title="Service Catalog"
      subtitle="Every service the firm sells, with its department, SLA and monthly price — straight from the backend catalog (GET /services/catalog). No prices are invented."
      actions={<button className="btn primary" onClick={() => reload()}>Refresh</button>}
    >
      <Section title="Services" sub={`${filtered.length} of ${services.length} services`}>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Search services…" />
        </Toolbar>
        {error && <div className="err-box show">⚠ {error}</div>}
        {loading && !services.length ? (
          <Loading />
        ) : filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Service</th><th>Department</th><th className="num">SLA</th><th className="num">Price</th><th>Description</th></tr></thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.id}>
                    <td><span className="cellmain">{s.name}</span></td>
                    <td><span className="chip">{departmentLabel(s.serviceDomain) || s.serviceDomain}</span></td>
                    <td className="num">{s.slaHours ? s.slaHours + 'h' : '—'}</td>
                    <td className="num">{s.monthlyPricePaise ? money0(s.monthlyPricePaise / 100) + ' / mo' : 'Custom'}</td>
                    <td><span className="cellsub">{s.description}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>{q ? 'No services match the search.' : 'Catalog unavailable — check the backend connection.'}</Empty>
        )}
      </Section>
      <p className="muted" style={{ fontSize: 12 }}>
        Departments covered: {new Set(services.map((s) => s.serviceDomain).filter(Boolean)).size} ·
        {' '}Catalog codes map to the ten CompanyOS verticals ({Object.keys(DEPARTMENT_BY_CODE).length} departments).
      </p>
    </Page>
  );
}
