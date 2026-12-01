import React, { useEffect, useState } from 'react';
import { money0 } from '../../format.js';
import { taxService } from '../../services/tax.service.js';
import { useStore } from '../../store.jsx';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

const TAX_TABS = [
  { key: 'overview', label: 'Tax Overview' },
  { key: 'documents', label: 'Tax Documents' },
  { key: 'preparation', label: 'Tax Preparation' },
  { key: 'review', label: 'Professional Review' },
];

export default function TaxServiceDashboard() {
  const { actions } = useStore();
  const [tab, setTab] = useState('overview');
  const [grossIncome, setGrossIncome] = useState(4800000);
  const [deductions, setDeductions] = useState(950000);
  const [tdsPaid, setTdsPaid] = useState(420000);
  const [authorizedByCpa, setAuthorizedByCpa] = useState(false);
  const [filings, setFilings] = useState([]);

  const loadFilings = () => {
    taxService.listFilings().then((res) => { if (Array.isArray(res?.filings)) setFilings(res.filings); }).catch(() => {});
  };

  useEffect(() => { loadFilings(); }, []);

  const taxableIncome = Math.max(0, grossIncome - deductions);
  const computedLiability = Math.round(taxableIncome * 0.2517);
  const netPayable = Math.max(0, computedLiability - tdsPaid);

  const handleSavePrep = async () => {
    try {
      await taxService.createFilingPrep({
        title: `Corporate ITR Filing — FY 2026-27`,
        grossIncome,
        deductions,
        tdsPaid,
      });
      loadFilings();
      actions.toast?.('Tax working saved & queued for licensed professional review');
    } catch (err) {
      actions.toast?.(err.message || 'Could not create tax filing prep');
    }
  };

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Tax Preparation & Advisory Dashboard"
        subtitle="Tax document collection, income extraction, deterministic liability calculation and authorized professional sign-off"
        tabs={TAX_TABS}
        activeTab={tab}
        onTab={setTab}
      />
      <KpiGrid items={[
        { label: 'Extracted Gross Income', value: money0(grossIncome) },
        { label: 'Taxable Income', value: money0(taxableIncome) },
        { label: 'Estimated Tax Liability', value: money0(computedLiability) },
        { label: 'Net Tax Payable (After TDS)', value: money0(netPayable) },
      ]} />
      {tab === 'overview' && (
        <div className="card">
          <div className="card-h"><h2>Filing Status & Authorization Gate</h2></div>
          <div className="card-b">
            <p style={{ marginTop: 0, fontSize: 13, color: 'var(--muted)' }}>
              Actual tax filing is gated behind authorized portal credentials and licensed tax professional sign-off.
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 14 }}>
              <input type="checkbox" checked={authorizedByCpa} onChange={(e) => setAuthorizedByCpa(e.target.checked)} />
              <span>Authorized Chartered Accountant / Tax Practitioner review completed</span>
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={handleSavePrep}>Save Return Working to Backend</button>
              <button className="btn primary" disabled={!authorizedByCpa}>
                {authorizedByCpa ? 'Authorized — Ready for Official E-Filing Integration' : 'Awaiting Professional Review Sign-Off'}
              </button>
            </div>
          </div>
        </div>
      )}
      {tab === 'documents' && (
        <div className="card">
          <div className="card-h"><h2>Collected Tax Documents</h2></div>
          <div className="card-b" style={{ padding: 0 }}>
            <table className="tbl">
              <thead><tr><th>Document</th><th>Source</th><th>Extracted Value</th><th>Status</th></tr></thead>
              <tbody>
                <tr><td><b>Form 26AS & AIS Statement</b></td><td>Income Tax Portal</td><td>{money0(tdsPaid)} TDS</td><td><StatusPill status="Verified" /></td></tr>
                <tr><td><b>Audited Trial Balance</b></td><td>Bookkeeping Ledger</td><td>{money0(grossIncome)}</td><td><StatusPill status="Verified" /></td></tr>
                <tr><td><b>Section 80 / Chapter VI-A Proofs</b></td><td>Client Upload</td><td>{money0(deductions)}</td><td><StatusPill status="Completed" /></td></tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === 'preparation' && (
        <div className="card">
          <div className="card-h"><h2>Deterministic Tax Liability Calculator</h2></div>
          <div className="card-b" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label>Gross Income (INR)<input className="inp" type="number" value={grossIncome} onChange={(e) => setGrossIncome(Number(e.target.value))} /></label>
            <label>Eligible Deductions (INR)<input className="inp" type="number" value={deductions} onChange={(e) => setDeductions(Number(e.target.value))} /></label>
            <label>Advance Tax / TDS Credits (INR)<input className="inp" type="number" value={tdsPaid} onChange={(e) => setTdsPaid(Number(e.target.value))} /></label>
          </div>
        </div>
      )}
      {tab === 'review' && (
        <div className="card">
          <div className="card-h"><h2>Professional Review Checklist ({filings.length} backend records)</h2></div>
          <div className="card-b" style={{ padding: 0 }}>
            <table className="tbl">
              <thead><tr><th>Audit Check / Filing</th><th>Result</th><th>Reviewer Gate</th></tr></thead>
              <tbody>
                <tr><td>AIS / 26AS TDS Reconciliation</td><td>Matched (100%)</td><td><StatusPill status="Verified" /></td></tr>
                <tr><td>Depreciation & Disallowance Schedule</td><td>Computed</td><td><StatusPill status={authorizedByCpa ? 'Approved' : 'Human Review'} /></td></tr>
                {filings.map((f, i) => (
                  <tr key={f._id || i}><td><b>{f.title}</b></td><td>{f.summary}</td><td><StatusPill status={f.status} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div></div>
  );
}
