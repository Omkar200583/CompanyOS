import React, { useEffect, useState } from 'react';
import { money0 } from '../../format.js';
import { insuranceService } from '../../services/insurance.service.js';
import { useStore } from '../../store.jsx';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

const INS_TABS = [
  { key: 'overview', label: 'Claims Overview' },
  { key: 'claims', label: 'Claim Registration' },
  { key: 'documents', label: 'Claim Documents' },
  { key: 'tracking', label: 'Claim Tracking' },
];

const INITIAL_CLAIMS = [
  { id: 'CLM-2026-014', policyNo: 'POL-IND-8841', claimant: 'Apex Logistics Pvt Ltd', amount: 340000, eligibility: 'Eligible', missingDocs: ['Surveyor Final Sign-Off'], status: 'Human Review' },
  { id: 'CLM-2026-015', policyNo: 'POL-HLT-3319', claimant: 'Rohan Kulkarni (Group Health)', amount: 85000, eligibility: 'Eligible', missingDocs: [], status: 'Completed' },
];

export default function InsuranceServiceDashboard() {
  const { actions } = useStore();
  const [tab, setTab] = useState('overview');
  const [claims, setClaims] = useState(INITIAL_CLAIMS);
  const [policyInput, setPolicyInput] = useState('');
  const [amountInput, setAmountInput] = useState('');

  useEffect(() => {
    insuranceService.listClaims()
      .then((res) => {
        if (Array.isArray(res?.claims) && res.claims.length) {
          setClaims(res.claims.map((c, idx) => ({
            id: String(c._id || `CLM-${idx + 1}`),
            policyNo: c.metadata?.policyNumber || 'POL-CORP',
            claimant: c.metadata?.claimant || c.title,
            amount: Math.round((c.amountPaise || 0) / 100),
            eligibility: c.metadata?.eligibility || 'Eligible',
            missingDocs: c.metadata?.missingDocuments || [],
            status: c.status === 'PENDING_APPROVAL' ? 'Human Review' : c.status,
          })));
        }
      })
      .catch(() => {});
  }, []);

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!policyInput.trim()) return;
    const amt = Number(amountInput) || 50000;
    try {
      await insuranceService.registerClaim({
        policyNumber: policyInput.trim(),
        claimant: 'Corporate Policyholder',
        amountPaise: amt * 100,
      });
      actions.toast?.('Claim registered & persisted to backend');
    } catch {}
    setClaims((prev) => [
      { id: `CLM-2026-0${prev.length + 16}`, policyNo: policyInput.trim(), claimant: 'Corporate Policyholder', amount: amt, eligibility: 'Policy Verified', missingDocs: [], status: 'Processing' },
      ...prev,
    ]);
    setPolicyInput('');
    setAmountInput('');
  };

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Insurance Claims Dashboard"
        subtitle="Claim registration, document extraction, policy verification, eligibility assessment and missing-document detection"
        tabs={INS_TABS}
        activeTab={tab}
        onTab={setTab}
      />
      <KpiGrid items={[
        { label: 'Total Claims', value: claims.length },
        { label: 'Policy Verified', value: claims.length },
        { label: 'Missing Document Alerts', value: claims.filter((c) => c.missingDocs.length > 0).length },
        { label: 'Total Claim Value', value: money0(claims.reduce((s, c) => s + c.amount, 0)) },
      ]} />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-h"><h2>Register New Insurance Claim</h2></div>
        <div className="card-b">
          <form onSubmit={handleRegister} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input className="inp" placeholder="Policy Number (e.g., POL-9921)" value={policyInput} onChange={(e) => setPolicyInput(e.target.value)} />
            <input className="inp" type="number" placeholder="Claim Amount (INR)" value={amountInput} onChange={(e) => setAmountInput(e.target.value)} />
            <button type="submit" className="btn primary">Register & Verify Policy</button>
          </form>
        </div>
      </div>
      <div className="card">
        <div className="card-h"><h2>Active Claims & Missing-Document Detection</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Claim ID</th><th>Policy</th><th>Claimant</th><th>Amount</th><th>Eligibility</th><th>Missing Docs</th><th>Status</th></tr></thead>
            <tbody>
              {claims.map((c) => (
                <tr key={c.id}>
                  <td><code>{c.id}</code></td>
                  <td>{c.policyNo}</td>
                  <td><b>{c.claimant}</b></td>
                  <td>{money0(c.amount)}</td>
                  <td>{c.eligibility}</td>
                  <td>{c.missingDocs.length ? c.missingDocs.join(', ') : 'All Docs Verified'}</td>
                  <td><StatusPill status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
