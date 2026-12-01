import React, { useState } from 'react';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

const COMP_TABS = [
  { key: 'overview', label: 'Compliance Overview' },
  { key: 'checks', label: 'Compliance Checks' },
  { key: 'regulations', label: 'Regulations' },
  { key: 'risk', label: 'Risk Monitoring' },
];

export default function ComplianceServiceDashboard() {
  const [tab, setTab] = useState('overview');
  const checks = [
    { name: 'GSTR-1 & GSTR-3B Monthly Filing', due: '20th of Month', risk: 'Low', status: 'Verified' },
    { name: 'GSTR-2B Input Tax Credit Match', due: '14th of Month', risk: 'Medium', status: 'Human Review' },
    { name: 'KYC & Beneficial Ownership Verification', due: 'Annual', risk: 'Low', status: 'Completed' },
    { name: 'TDS Quarterly Return (24Q / 26Q)', due: '31st Quarter End', risk: 'Low', status: 'Active' },
  ];

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="GST & Regulatory Compliance Dashboard"
        subtitle="Regulatory requirements, document verification, risk assessment, deadline tracking and compliance reports"
        tabs={COMP_TABS}
        activeTab={tab}
        onTab={setTab}
      />
      <KpiGrid items={[
        { label: 'Active Mandates', value: checks.length },
        { label: 'Verified Filings', value: 2 },
        { label: 'Upcoming Deadlines', value: 2 },
        { label: 'Overall Risk Rating', value: 'Low' },
      ]} />
      <div className="card">
        <div className="card-h"><h2>{tab === 'risk' ? 'Risk Monitoring Matrix' : tab === 'regulations' ? 'Applicable Regulations' : 'Compliance Checks & Deadlines'}</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Compliance Requirement</th><th>Deadline</th><th>Risk Level</th><th>Status</th></tr></thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.name}><td><b>{c.name}</b></td><td>{c.due}</td><td>{c.risk}</td><td><StatusPill status={c.status} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
