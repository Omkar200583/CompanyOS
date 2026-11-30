import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client.js';

const bwBox = {
  border: '1px solid #111',
  background: '#fff',
  color: '#111',
  padding: '16px',
  marginBottom: '16px',
  fontFamily: 'system-ui, sans-serif',
};

export function RoleDashboardShell({ roleTitle, roleCode, allowedActions }) {
  const [data, setData] = useState({ departments: [], metrics: {}, items: [] });
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('ACCOUNTING');
  const [amountRupees, setAmountRupees] = useState('5000');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/firm-ops/overview');
      setData(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleCreateRequest(e) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/firm-ops/work-items', {
        method: 'POST',
        body: JSON.stringify({
          department,
          title,
          amountPaise: Math.round(Number(amountRupees || 0) * 100),
        }),
      });
      setTitle('');
      await loadOverview();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleApprove(id, decision) {
    try {
      await apiFetch(`/firm-ops/work-items/${id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      await loadOverview();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div style={{ maxWidth: '1100px', margin: '24px auto', padding: '0 16px', color: '#111' }}>
      <header style={{ ...bwBox, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '20px' }}>{roleTitle}</h1>
          <small>Role Scope: {roleCode} | Live Backend + AI Engine Connected</small>
        </div>
        <button onClick={loadOverview} style={{ border: '1px solid #111', background: '#111', color: '#fff', padding: '8px 14px', cursor: 'pointer' }}>
          Refresh Data
        </button>
      </header>

      {error && <div style={{ ...bwBox, borderWidth: '2px' }}>Error: {error}</div>}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', marginBottom: '16px' }}>
        <div style={bwBox}><strong>Total Operations</strong><div>{data.metrics?.totalItems ?? 0}</div></div>
        <div style={bwBox}><strong>Pending Approvals</strong><div>{data.metrics?.pendingApprovals ?? 0}</div></div>
        <div style={bwBox}><strong>Completed</strong><div>{data.metrics?.completed ?? 0}</div></div>
        <div style={bwBox}><strong>Total Value (INR)</strong><div>Rs. {((data.metrics?.totalVolumePaise ?? 0) / 100).toFixed(2)}</div></div>
      </section>

      {allowedActions.includes('CREATE_SERVICE_REQUEST') && (
        <form onSubmit={handleCreateRequest} style={bwBox}>
          <h2 style={{ marginTop: 0, fontSize: '16px' }}>New Service / Department Request</h2>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select value={department} onChange={(e) => setDepartment(e.target.value)} style={{ border: '1px solid #111', padding: '8px' }}>
              {(data.departments || []).map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Request / Filing / Claim Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{ border: '1px solid #111', padding: '8px', flex: 1 }}
            />
            <input
              type="number"
              min="0"
              placeholder="Amount (INR)"
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              style={{ border: '1px solid #111', padding: '8px', width: '140px' }}
            />
            <button type="submit" style={{ border: '1px solid #111', background: '#111', color: '#fff', padding: '8px 16px', cursor: 'pointer' }}>
              Submit to AI Workflow
            </button>
          </div>
        </form>
      )}

      <section style={bwBox}>
        <h2 style={{ marginTop: 0, fontSize: '16px' }}>Active Department Operations (10 Service Verticals)</h2>
        {loading ? (
          <p>Loading live records...</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #111', textAlign: 'left' }}>
                <th style={{ padding: '8px' }}>Department</th>
                <th style={{ padding: '8px' }}>Title</th>
                <th style={{ padding: '8px' }}>Status</th>
                <th style={{ padding: '8px' }}>Amount</th>
                <th style={{ padding: '8px' }}>AI Note</th>
                {allowedActions.includes('APPROVE') && <th style={{ padding: '8px' }}>Human Gate</th>}
              </tr>
            </thead>
            <tbody>
              {(data.items || []).map((item) => (
                <tr key={item._id} style={{ borderBottom: '1px solid #ccc' }}>
                  <td style={{ padding: '8px' }}>{item.department}</td>
                  <td style={{ padding: '8px' }}>{item.title}</td>
                  <td style={{ padding: '8px' }}><strong>{item.status}</strong></td>
                  <td style={{ padding: '8px' }}>Rs. {(item.amountPaise / 100).toFixed(2)}</td>
                  <td style={{ padding: '8px' }}>{item.aiSummary || '-'}</td>
                  {allowedActions.includes('APPROVE') && (
                    <td style={{ padding: '8px' }}>
                      {item.status === 'PENDING_APPROVAL' ? (
                        <>
                          <button onClick={() => handleApprove(item._id, 'APPROVED')} style={{ border: '1px solid #111', background: '#111', color: '#fff', marginRight: '6px', padding: '4px 8px', cursor: 'pointer' }}>Approve</button>
                          <button onClick={() => handleApprove(item._id, 'REJECTED')} style={{ border: '1px solid #111', background: '#fff', color: '#111', padding: '4px 8px', cursor: 'pointer' }}>Reject</button>
                        </>
                      ) : (
                        <span>{item.approvedBy ? 'Reviewed' : 'Auto'}</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}