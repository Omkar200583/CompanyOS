import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import IC, { Empty, ErrBox } from '../../components.jsx';
import { money0 } from '../../format.js';
import { departmentLabel } from '../../services/departments.service.js';

/**
 * Ten-department service interface: catalog grid, service detail, purchase
 * button into checkout, request form, and department case/workflow status.
 * Catalog data comes from `GET /services/catalog`; cases from `/departments`.
 */
const ICONS = {
  ACCOUNTING: IC.list,
  TAX: IC.file,
  GST_COMPLIANCE: IC.shield,
  PAYROLL_HR: IC.users,
  INSURANCE: IC.checkSquare,
  RECRUITMENT: IC.user,
  CUSTOMER_SUPPORT: IC.chat,
  VENDOR_MANAGEMENT: IC.building,
  FINANCIAL_ADVISORY: IC.chart,
  CLIENT_MANAGEMENT: IC.briefcase || IC.dashboard,
};

const STATUS_BADGE = {
  PENDING_APPROVAL: 'b-pending_approval',
  APPROVED: 'b-approved',
  REJECTED: 'b-invalid', FAILED: 'b-invalid',
  RESOLVED: 'b-approved',
  IN_PROGRESS: 'b-processing',
  DRAFT: 'b-uploaded',
  AWAITING_EXPERT: 'b-pending_approval',
  COMPLETED: 'b-completed',
};

export function DepartmentsCatalogView({ ctl, onBuy }) {
  const { groups, catalogUnavailable, error, loading, reload, loadCases, cases } = ctl;
  const [openCode, setOpenCode] = useState(null);
  const navigate = useNavigate();

  const open = groups.find((g) => g.code === openCode);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div className="card">
        <div className="card-h">
          <h2>CompanyOS Service Departments</h2>
          <span className="sub">{groups.reduce((n, g) => n + g.services.length, 0)} live services across 10 departments</span>
          <span className="right">
            <button className="btn sm ghost" onClick={reload}>{IC.refresh} Refresh catalog</button>
          </span>
        </div>
        {error && catalogUnavailable && (
          <div className="card-b" style={{ paddingTop: 0 }}>
            <ErrBox e={{ code: 'CATALOG', message: error + ' — department pages remain available; live pricing will appear once the catalog endpoint is reachable.' }} />
          </div>
        )}
        <div className="card-b">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 12 }}>
            {groups.map((d) => (
              <button
                key={d.code}
                className="dept-card"
                onClick={() => {
                  setOpenCode(d.code === openCode ? null : d.code);
                  if (d.code !== openCode) loadCases(d.code);
                }}
                aria-expanded={openCode === d.code}
              >
                <span className="ic" aria-hidden="true">{ICONS[d.code] || IC.list}</span>
                <div style={{ minWidth: 0 }}>
                  <b>{d.name}</b>
                  <small>{d.services.length ? `${d.services.length} service${d.services.length > 1 ? 's' : ''}` : 'on request'}</small>
                </div>
                <span className="chip">{d.code}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {open && (
        <div className="card">
          <div className="card-h">
            <h2>{open.name}</h2>
            <span className="sub">{open.blurb}</span>
            <span className="right">
              <button className="btn sm ghost" onClick={() => setOpenCode(null)}>{IC.x} Close</button>
            </span>
          </div>
          <div className="card-b" style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
              {open.services.length === 0 && (
                <Empty>
                  No catalog services published under this department yet — pricing is available on request. The
                  department still accepts engagement requests.
                </Empty>
              )}
              {open.services.map((svc) => (
                <ServiceDetailCard key={svc.id} svc={svc} onBuy={onBuy} />
              ))}
            </div>
            {open.typical.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Typical engagements</div>
                <div className="flex" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {open.typical.map((t) => (
                    <span className="tag" key={t}>{t}</span>
                  ))}
                </div>
              </div>
            )}
            <DepartmentCasesBlock department={open.code} cases={cases} />
          </div>
        </div>
      )}
    </div>
  );
}

function ServiceDetailCard({ svc, onBuy }) {
  const navigate = useNavigate();
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 14, background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span className="chip">{svc.serviceDomain || svc.domain}</span>
        <small>SLA {svc.slaHours ? svc.slaHours + 'h' : '—'}</small>
      </div>
      <b style={{ fontSize: 15 }}>{svc.name}</b>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', flex: 1 }}>{svc.description || 'Professional engagement delivered by the CompanyOS team through the AI workflow.'}</p>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b>{svc.monthlyPricePaise ? <>{money0(svc.monthlyPricePaise / 100)} / mo</> : 'Custom pricing'}</b>
        <span className="flex" style={{ gap: 6 }}>
          <button className="btn sm" onClick={() => navigate('/app/portal')}>Start request</button>
          {onBuy && svc.monthlyPricePaise ? (
            <button className="btn primary sm" onClick={() => onBuy(svc)}>{IC.card || IC.zap} Buy</button>
          ) : null}
        </span>
      </div>
    </div>
  );
}

function DepartmentCasesBlock({ department, cases }) {
  if (!cases || !cases.length) {
    return <Empty>No live records for this department yet — submit a service request to create the first engagement.</Empty>;
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Engagement</th>
            <th>Status</th>
            <th>Priority</th>
            <th className="num">Amount</th>
            <th>Approval</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => {
            const id = c._id || c.id;
            return (
              <tr key={id}>
                <td>
                  <span className="cellmain">{c.title}</span>
                  {c.summary ? <span className="cellsub" style={{ display: 'block' }}>{c.summary}</span> : null}
                </td>
                <td><span className={`badge ${STATUS_BADGE[c.status] || 'b-uploaded'}`}>{c.status}</span></td>
                <td>{c.priority || '—'}</td>
                <td className="num">{c.amountPaise ? money0(c.amountPaise / 100) : '—'}</td>
                <td>
                  {c.requiresHumanApproval && !['APPROVED', 'RESOLVED', 'REJECTED'].includes(c.status)
                    ? <span className="badge b-pending_approval">Needs approval</span>
                    : c.approvedBy
                      ? <span className="badge b-approved">Approved</span>
                      : <span className="muted">Auto</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Request form used inside department pages: creates + submits a service request. */
export function DepartmentRequestForm({ services, onSubmit, busy }) {
  const [serviceId, setServiceId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const opts = services.length ? services : [];
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!serviceId || !title.trim()) return;
        const done = await onSubmit({ serviceId, title: title.trim(), description: description.trim() || null, files });
        if (done) {
          setTitle('');
          setDescription('');
          setFiles([]);
        }
      }}
    >
      <div className="card-h">
        <h2>Request a department engagement</h2>
        <span className="sub">routed into the CompanyOS AI workflow</span>
      </div>
      <div className="card-b" style={{ display: 'grid', gap: 10, maxWidth: 680 }}>
        <div className="field">
          <label>Service</label>
          <select required value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="" disabled>Select a service…</option>
            {opts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {departmentLabel(s.serviceDomain || s.domain)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Engagement title</label>
          <input required placeholder="e.g., Q3 GSTR-3B filing" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>Scope / notes</label>
          <textarea rows={3} placeholder="Period, entities, special instructions" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="field">
          <label>Attach documents (PDF, PNG, JPG, CSV)</label>
          <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.csv" onChange={(e) => setFiles(Array.from(e.target.files || []))} />
        </div>
        <div>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Submitting…' : 'Create & run workflow'}
          </button>
        </div>
      </div>
    </form>
  );
}
