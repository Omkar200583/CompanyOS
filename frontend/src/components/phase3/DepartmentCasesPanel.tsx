import React, { useEffect, useState } from 'react';

interface DepartmentCaseItem {
  _id: string;
  clientCompanyId: string;
  department: string;
  title: string;
  summary: string;
  status: string;
  priority: string;
  amountPaise: number;
  requiresHumanApproval: boolean;
  resolutionNotes?: string | null;
}

interface DepartmentCasesPanelProps {
  token: string;
  baseUrl?: string;
  clients?: Array<{ id: string; name: string }>;
}

const boxStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '16px',
};

const btnStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '6px 12px',
  cursor: 'pointer',
  fontSize: '13px',
};

const inputStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '6px 8px',
  fontSize: '13px',
};

const DEPARTMENTS = [
  'FINANCE_ACCOUNTING',
  'TAX_OPERATIONS',
  'LEGAL_COMPLIANCE',
  'INSURANCE_CLAIMS',
  'RECRUITMENT_HR',
  'CUSTOMER_SUPPORT',
  'BUSINESS_OPERATIONS',
];

export const DepartmentCasesPanel: React.FC<DepartmentCasesPanelProps> = ({ token, baseUrl, clients = [] }) => {
  const [cases, setCases] = useState<DepartmentCaseItem[]>([]);
  const [filterDept, setFilterDept] = useState<string>('ALL');
  const [clientCompanyId, setClientCompanyId] = useState<string>(clients[0]?.id ?? '');
  const [department, setDepartment] = useState<string>('FINANCE_ACCOUNTING');
  const [title, setTitle] = useState<string>('');
  const [summary, setSummary] = useState<string>('');
  const [priority, setPriority] = useState<string>('medium');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!clientCompanyId && clients[0]?.id) setClientCompanyId(clients[0].id);
  }, [clients, clientCompanyId]);

  // Paths below already include /api/v1, so strip it from the configured base.
  const apiBase = (baseUrl ?? '').replace(/\/+$/, '').replace(/\/api\/v1$/, '');

  async function loadCases() {
    setErrorMsg('');
    try {
      const q = filterDept !== 'ALL' ? `?department=${encodeURIComponent(filterDept)}` : '';
      const res = await fetch(`${apiBase}/api/v1/departments${q}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || data?.error || 'Failed to load department cases');
      setCases(data.cases ?? []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load department cases');
    }
  }

  useEffect(() => {
    if (token) loadCases();
  }, [token, filterDept]);

  async function handleCreateCase(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await fetch(`${apiBase}/api/v1/departments/cases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientCompanyId,
          department,
          title,
          summary,
          priority,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || data?.error || 'Failed to create case');
      setTitle('');
      setSummary('');
      setStatusMsg(`Case created (${data.case?.status}).`);
      await loadCases();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create department case');
    }
  }

  async function handleResolveCase(caseId: string, decision: 'APPROVED' | 'RESOLVED') {
    const notes = (resolutionNotes[caseId] ?? '').trim() || 'Completed and verified.';
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await fetch(`${apiBase}/api/v1/departments/cases/${encodeURIComponent(caseId)}/resolve`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ decision, resolutionNotes: notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || data?.error || 'Failed to resolve case');
      setStatusMsg(`Case marked ${decision}.`);
      await loadCases();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not resolve case');
    }
  }

  return (
    <div style={boxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid #111111', paddingBottom: '8px' }}>
        <h3 style={{ margin: 0, fontSize: '15px' }}>Department Service Workflows</h3>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <select style={inputStyle} value={filterDept} onChange={(e) => setFilterDept(e.target.value)}>
            <option value="ALL">ALL DEPARTMENTS</option>
            {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <button type="button" style={btnStyle} onClick={loadCases}>Refresh</button>
        </div>
      </div>

      {statusMsg && <div style={{ border: '1px solid #111111', padding: '8px', marginBottom: '10px', fontSize: '13px' }}>{statusMsg}</div>}
      {errorMsg && <div style={{ border: '1px solid #111111', padding: '8px', marginBottom: '10px', fontSize: '13px', fontWeight: 700 }}>{errorMsg}</div>}

      <form onSubmit={handleCreateCase} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
        <input style={inputStyle} placeholder="Client Company ID" value={clientCompanyId} onChange={(e) => setClientCompanyId(e.target.value)} required />
        <select style={inputStyle} value={department} onChange={(e) => setDepartment(e.target.value)}>
          {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select style={inputStyle} value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="low">low</option>
          <option value="medium">medium</option>
          <option value="high">high</option>
          <option value="critical">critical</option>
        </select>
        <input style={{ ...inputStyle, minWidth: '180px' }} placeholder="Case title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <input style={{ ...inputStyle, flex: 1, minWidth: '220px' }} placeholder="Scope or operational details" value={summary} onChange={(e) => setSummary(e.target.value)} required />
        <button type="submit" style={btnStyle}>Create Case</button>
      </form>

      {cases.length === 0 ? (
        <div style={{ fontSize: '13px' }}>No department cases in the current filter.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
          {cases.map((c) => (
            <div key={c._id} style={{ border: '1px solid #cccccc', padding: '10px' }}>
              <div><strong>[{c.status}]</strong> <strong>{c.department}</strong> ({c.priority}) — {c.title}</div>
              <div style={{ marginTop: '4px' }}>{c.summary}</div>
              {!['APPROVED', 'REJECTED', 'RESOLVED'].includes(c.status) ? (
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <input
                    style={{ ...inputStyle, flex: 1 }}
                    placeholder="Resolution or approval notes"
                    value={resolutionNotes[c._id] ?? ''}
                    onChange={(e) => setResolutionNotes((prev) => ({ ...prev, [c._id]: e.target.value }))}
                  />
                  <button type="button" style={btnStyle} onClick={() => handleResolveCase(c._id, 'APPROVED')}>Approve</button>
                  <button type="button" style={btnStyle} onClick={() => handleResolveCase(c._id, 'RESOLVED')}>Resolve</button>
                </div>
              ) : (
                <div style={{ marginTop: '6px' }}><strong>Notes:</strong> {c.resolutionNotes}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};