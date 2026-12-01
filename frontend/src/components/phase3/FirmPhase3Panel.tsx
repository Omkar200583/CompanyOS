import React, { useEffect, useState } from 'react';
import { phase3Api } from '../../api/phase3.api';

interface FirmPhase3PanelProps {
  token: string;
  baseUrl?: string;
  clients?: Array<{ id: string; name: string }>;
  services?: Array<{ id: string; name: string; serviceDomain?: string }>;
}

const monoBoxStyle: React.CSSProperties = {
  border: '1px solid #111111',
  backgroundColor: '#ffffff',
  color: '#111111',
  padding: '16px',
  fontFamily: 'inherit',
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

export const FirmPhase3Panel: React.FC<FirmPhase3PanelProps> = ({ token, baseUrl, clients = [], services = [] }) => {
  // Shared request options for every phase3 API call in this component.
  const opts = { token, baseUrl };
  const [insights, setInsights] = useState<any>(null);
  const [retention, setRetention] = useState<any>(null);
  const [sla, setSla] = useState<any>(null);
  const [docCollection, setDocCollection] = useState<any>(null);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [escalations, setEscalations] = useState<any[]>([]);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Recurring schedule form state
  const [selectedClientId, setSelectedClientId] = useState<string>(clients[0]?.id ?? '');
  const [selectedServiceId, setSelectedServiceId] = useState<string>(services[0]?.id ?? '');
  const [taskName, setTaskName] = useState<string>('Monthly GST & Ledger Cycle');
  const [cadence, setCadence] = useState<string>('monthly');
  const [slaHours, setSlaHours] = useState<number>(48);

  // Escalation resolution notes state
  const [resolutionMap, setResolutionMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selectedClientId && clients[0]?.id) setSelectedClientId(clients[0].id);
  }, [clients, selectedClientId]);

  useEffect(() => {
    if (!selectedServiceId && services[0]?.id) setSelectedServiceId(services[0].id);
  }, [services, selectedServiceId]);

  async function refreshAll() {
    setErrorMsg('');
    try {
      const [insRes, retRes, slaRes, docRes, schRes, escRes] = await Promise.all([
        phase3Api.getInsightsSummary(opts),
        phase3Api.getRenewals(opts, null, 30),
        phase3Api.getSlaCompliance(opts, null),
        phase3Api.getDocCollectionStatus(opts, null),
        phase3Api.getSchedules(opts, null),
        phase3Api.listEscalations(opts),
      ]);
      setInsights(insRes.insights);
      setRetention(retRes.retention);
      setSla(slaRes.sla);
      setDocCollection(docRes.docCollection);
      setSchedules(schRes.schedules ?? []);
      setEscalations(escRes.escalations ?? []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load Phase 3 firm data');
    }
  }

  useEffect(() => {
    if (token) refreshAll();
  }, [token]);

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      const svc = services.find((s) => s.id === selectedServiceId);
      await phase3Api.createSchedule(
        opts,
        {
          clientCompanyId: selectedClientId,
          serviceId: selectedServiceId,
          serviceDomain: svc?.serviceDomain ?? 'ACCOUNTING',
          taskName,
          cadence,
          slaHours: Number(slaHours) || 48,
        },
      );
      setStatusMsg('Recurring schedule created.');
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create schedule');
    }
  }

  async function handleRunSchedule(scheduleId: string) {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await phase3Api.runSchedule(opts, scheduleId);
      setStatusMsg(`Executed schedule -> Service Request ${res.createdServiceRequestId}`);
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Schedule execution failed');
    }
  }

  async function handleRunDue() {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await phase3Api.runDueSchedules(opts);
      setStatusMsg(`Ran ${res.executedCount} due recurring task(s).`);
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Run-due failed');
    }
  }

  async function handleEvaluateSla() {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await phase3Api.evaluateSla(opts, null);
      setStatusMsg(`SLA evaluated. Emitted ${res.emittedAlerts} alert(s).`);
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'SLA evaluation failed');
    }
  }

  async function handleSendDocReminders() {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await phase3Api.sendDocReminders(opts, null);
      setStatusMsg(`Sent ${res.remindersSent} missing-document reminder(s).`);
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send reminders');
    }
  }

  async function handleNotifyRenewals() {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await phase3Api.triggerRenewalNotifications(opts, null, 30);
      setStatusMsg(`Dispatched ${res.notificationsSent} renewal/retention alert(s).`);
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to send renewal notifications');
    }
  }

  async function handleResolveEscalation(escalationId: string) {
    const notes = (resolutionMap[escalationId] ?? '').trim();
    if (!notes) {
      setErrorMsg('Enter resolution notes before resolving an escalation.');
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    try {
      await phase3Api.resolveEscalation(opts, escalationId, notes);
      setStatusMsg('Escalation marked RESOLVED.');
      await refreshAll();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to resolve escalation');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', color: '#111111' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #111111', paddingBottom: '8px' }}>
        <h2 style={{ margin: 0, fontSize: '18px' }}>Firm Operations, Retention & Escalations</h2>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" style={monoBtnStyle} onClick={refreshAll}>Refresh</button>
          <button type="button" style={monoBtnStyle} onClick={handleEvaluateSla}>Evaluate SLA</button>
          <button type="button" style={monoBtnStyle} onClick={handleSendDocReminders}>Remind Missing Docs</button>
          <button type="button" style={monoBtnStyle} onClick={handleNotifyRenewals}>Notify Renewals</button>
          <button type="button" style={monoBtnStyle} onClick={handleRunDue}>Run Due Schedules</button>
        </div>
      </div>

      {statusMsg && <div style={{ border: '1px solid #111111', padding: '8px 12px', fontSize: '13px' }}>{statusMsg}</div>}
      {errorMsg && <div style={{ border: '1px solid #111111', padding: '8px 12px', fontSize: '13px', fontWeight: 700 }}>{errorMsg}</div>}

      {/* Executive Summary Metrics */}
      {insights && (
        <div style={monoBoxStyle}>
          <h3 style={{ marginTop: 0, fontSize: '15px' }}>Cross-Client Portfolio & Operations</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px', fontSize: '13px' }}>
            <div><strong>Clients:</strong> {insights.portfolio?.totalClients ?? 0}</div>
            <div><strong>Avg Health Score:</strong> {insights.portfolio?.averageHealthScore ?? 100}/100</div>
            <div><strong>MRR:</strong> INR {insights.portfolio?.totalMonthlyRecurringRupees ?? 0}</div>
            <div><strong>Collection Rate:</strong> {insights.portfolio?.collectionRatePercent ?? 100}%</div>
            <div><strong>SLA Compliance:</strong> {sla?.slaCompliancePercent ?? insights.operations?.slaCompliancePercent ?? 100}%</div>
            <div><strong>SLA Breaches:</strong> {sla?.breachedCount ?? insights.operations?.breachedSlaCount ?? 0}</div>
            <div><strong>Doc Completeness:</strong> {docCollection?.averageCompletenessPercent ?? 100}%</div>
            <div><strong>High Churn Risk:</strong> {insights.portfolio?.highChurnRiskClients ?? 0}</div>
          </div>
        </div>
      )}

      {/* Client Retention & Renewal Candidates */}
      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Client Retention & Upcoming Renewals</h3>
        <div style={{ fontSize: '13px', marginBottom: '8px' }}>
          Expiring Soon: <strong>{retention?.expiringSoonCount ?? 0}</strong> | Past Due: <strong>{retention?.pastDueCount ?? 0}</strong> | High Churn Risk: <strong>{retention?.highChurnRiskCount ?? 0}</strong>
        </div>
        {(retention?.candidates ?? []).length === 0 ? (
          <div style={{ fontSize: '13px' }}>No active subscription renewal candidates found.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Client</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Service</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Days Left</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Churn Risk</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {(retention?.candidates ?? []).map((c: any) => (
                <tr key={c.subscriptionId}>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{c.clientName}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{c.serviceName}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{c.daysUntilRenewal ?? 'N/A'}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{c.churnRiskLevel} ({c.churnRiskScore})</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{c.recommendedAction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Recurring Schedules */}
      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Recurring Operational Schedules</h3>
        <form onSubmit={handleCreateSchedule} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          <input
            style={monoInputStyle}
            placeholder="Client Company ID"
            value={selectedClientId}
            onChange={(e) => setSelectedClientId(e.target.value)}
            required
          />
          <input
            style={monoInputStyle}
            placeholder="Service ID"
            value={selectedServiceId}
            onChange={(e) => setSelectedServiceId(e.target.value)}
            required
          />
          <input
            style={monoInputStyle}
            placeholder="Task Name"
            value={taskName}
            onChange={(e) => setTaskName(e.target.value)}
            required
          />
          <select style={monoInputStyle} value={cadence} onChange={(e) => setCadence(e.target.value)}>
            <option value="daily">daily</option>
            <option value="weekly">weekly</option>
            <option value="monthly">monthly</option>
            <option value="quarterly">quarterly</option>
            <option value="annual">annual</option>
          </select>
          <input
            type="number"
            style={{ ...monoInputStyle, width: '80px' }}
            value={slaHours}
            onChange={(e) => setSlaHours(Number(e.target.value))}
            min={1}
            max={2160}
          />
          <button type="submit" style={monoBtnStyle}>Add Schedule</button>
        </form>

        {schedules.length === 0 ? (
          <div style={{ fontSize: '13px' }}>No recurring schedules configured.</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Task</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Domain</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Cadence</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Status</th>
                <th style={{ textAlign: 'left', borderBottom: '1px solid #111111', padding: '6px' }}>Run</th>
              </tr>
            </thead>
            <tbody>
              {schedules.map((s) => (
                <tr key={s._id}>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{s.taskName}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{s.serviceDomain}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{s.cadence}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>{s.status}</td>
                  <td style={{ borderBottom: '1px solid #cccccc', padding: '6px' }}>
                    <button type="button" style={monoBtnStyle} onClick={() => handleRunSchedule(String(s._id))}>Run Now</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Escalations Queue */}
      <div style={monoBoxStyle}>
        <h3 style={{ marginTop: 0, fontSize: '15px' }}>Escalation Cases</h3>
        {escalations.length === 0 ? (
          <div style={{ fontSize: '13px' }}>No escalations recorded.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
            {escalations.map((esc) => {
              const id = String(esc._id);
              return (
                <div key={id} style={{ border: '1px solid #cccccc', padding: '10px' }}>
                  <div>
                    <strong>[{esc.status}]</strong> <strong>{esc.category}</strong> ({esc.severity}) — {esc.title}
                  </div>
                  <div style={{ marginTop: '4px' }}>{esc.description}</div>
                  {esc.status !== 'RESOLVED' ? (
                    <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                      <input
                        style={{ ...monoInputStyle, flex: 1 }}
                        placeholder="Resolution notes"
                        value={resolutionMap[id] ?? ''}
                        onChange={(e) => setResolutionMap((prev) => ({ ...prev, [id]: e.target.value }))}
                      />
                      <button type="button" style={monoBtnStyle} onClick={() => handleResolveEscalation(id)}>Resolve</button>
                    </div>
                  ) : (
                    <div style={{ marginTop: '6px' }}><strong>Resolution:</strong> {esc.resolutionNotes}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};