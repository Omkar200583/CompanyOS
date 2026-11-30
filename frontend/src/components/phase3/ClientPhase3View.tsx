import React, { useEffect, useState } from 'react';
import { phase3Api } from '../../api/phase3.api';

interface ClientPhase3ViewProps {
  token: string;
  baseUrl?: string;
  clientCompanyId: string;
}

const monoBoxStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '16px',
};

const monoBtnStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '6px 12px',
  cursor: 'pointer',
  fontSize: '13px',
};

const monoInputStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '6px 8px',
  fontSize: '13px',
};

export const ClientPhase3View: React.FC<ClientPhase3ViewProps> = ({ token, baseUrl, clientCompanyId }) => {
  // Shared request options for every phase3 API call in this component.
  const opts = { token, baseUrl };
  const [clientValue, setClientValue] = useState<any>(null);
  const [sla, setSla] = useState<any>(null);
  const [docCollection, setDocCollection] = useState<any>(null);
  const [escalations, setEscalations] = useState<any[]>([]);
  const [category, setCategory] = useState<string>('CLIENT_COMPLAINT');
  const [severity, setSeverity] = useState<string>('high');
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  async function loadClientPhase3() {
    setErrorMsg('');
    try {
      const [cvRes, slaRes, docRes, escRes] = await Promise.all([
        phase3Api.getClientValue(opts, clientCompanyId),
        phase3Api.getSlaCompliance(opts, clientCompanyId),
        phase3Api.getDocCollectionStatus(opts, clientCompanyId),
        phase3Api.listEscalations(opts, { clientCompanyId }),
      ]);
      setClientValue(cvRes.clientValue);
      setSla(slaRes.sla);
      setDocCollection(docRes.docCollection);
      setEscalations(escRes.escalations ?? []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load client health and SLA status');
    }
  }

  useEffect(() => {
    if (token && clientCompanyId) loadClientPhase3();
  }, [token, clientCompanyId]);

  async function handleRaiseEscalation(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    try {
      await phase3Api.createEscalation(
        opts,
        {
          clientCompanyId,
          category,
          severity,
          title,
          description,
        },
      );
      setTitle('');
      setDescription('');
      setFeedback('Escalation submitted to the firm team.');
      await loadClientPhase3();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit escalation');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', color: '#111111' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #111111', paddingBottom: '8px' }}>
        <h2 style={{ margin: 0, fontSize: '18px' }}>Account Health, SLA & Escalations</h2>
        <button type="button" style={monoBtnStyle} onClick={loadClientPhase3}>Refresh</button>
      </div>

      {feedback && <div style={{ border: '1px solid #111111', padding: '8px 12px', fontSize: '13px' }}>{feedback}</div>}
      {errorMsg && <div style={{ border: '1px solid #111111', padding: '8px 12px', fontSize: '13px', fontWeight: 700 }}>{errorMsg}</div>}

      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Health & SLA Overview</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px', fontSize: '13px' }}>
          <div><strong>Health Score:</strong> {clientValue?.healthScore ?? 100}/100</div>
          <div><strong>SLA Compliance:</strong> {sla?.slaCompliancePercent ?? 100}%</div>
          <div><strong>Doc Completeness:</strong> {docCollection?.averageCompletenessPercent ?? 100}%</div>
        </div>
      </div>

      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Raise an Escalation</h3>
        <form onSubmit={handleRaiseEscalation} style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '600px' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <select style={monoInputStyle} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="CLIENT_COMPLAINT">CLIENT_COMPLAINT</option>
              <option value="SLA_BREACH">SLA_BREACH</option>
              <option value="COMPLIANCE_ALERT">COMPLIANCE_ALERT</option>
              <option value="EXPERT_BLOCKER">EXPERT_BLOCKER</option>
            </select>
            <select style={monoInputStyle} value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="critical">critical</option>
            </select>
          </div>
          <input
            style={monoInputStyle}
            placeholder="Escalation title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <textarea
            rows={3}
            style={monoInputStyle}
            placeholder="Describe the blocker, SLA issue, or compliance question"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
          <div>
            <button type="submit" style={monoBtnStyle}>Submit Escalation</button>
          </div>
        </form>
      </div>

      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Your Escalation History</h3>
        {escalations.length === 0 ? (
          <div style={{ fontSize: '13px' }}>No escalations submitted yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            {escalations.map((esc) => (
              <div key={esc._id} style={{ border: '1px solid #cccccc', padding: '10px' }}>
                <div><strong>[{esc.status}]</strong> {esc.title} ({esc.category})</div>
                <div style={{ marginTop: '4px' }}>{esc.description}</div>
                {esc.resolutionNotes && <div style={{ marginTop: '4px' }}><strong>Resolution:</strong> {esc.resolutionNotes}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};