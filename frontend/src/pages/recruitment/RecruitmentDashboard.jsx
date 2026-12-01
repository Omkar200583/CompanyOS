import React, { useEffect, useState } from 'react';
import { recruitmentService } from '../../services/recruitment.service.js';
import { useStore } from '../../store.jsx';
import { DomainHeader, KpiGrid, StatusPill } from '../../components/common/DomainPrimitives.jsx';

const REC_TABS = [
  { key: 'overview', label: 'Recruitment Overview' },
  { key: 'openings', label: 'Job Openings' },
  { key: 'candidates', label: 'Candidates' },
  { key: 'screening', label: 'Screening' },
  { key: 'interviews', label: 'Interviews' },
];

const INITIAL_CANDIDATES = [
  { id: 'CND-1', name: 'Ananya Deshmukh', role: 'Senior Python / LangGraph Engineer', match: '95%', interview: 'Thu, 3:00 PM', decision: 'Human Review', remote: false },
  { id: 'CND-2', name: 'Vikramaditya Nair', role: 'Chartered Accountant (Tax & GST)', match: '91%', interview: 'Fri, 11:30 AM', decision: 'Human Review', remote: false },
  { id: 'CND-3', name: 'Sneha Joshi', role: 'Enterprise Account Manager', match: '87%', interview: 'Completed', decision: 'Approved', remote: false },
];

export default function RecruitmentServiceDashboard() {
  const { actions } = useStore();
  const [tab, setTab] = useState('overview');
  const [candidates, setCandidates] = useState(INITIAL_CANDIDATES);

  useEffect(() => {
    recruitmentService.getPipeline()
      .then((res) => {
        if (Array.isArray(res?.candidates) && res.candidates.length) {
          setCandidates(res.candidates.map((c) => ({
            id: String(c._id),
            name: c.metadata?.candidateName || c.title,
            role: c.metadata?.roleTitle || 'Specialist Role',
            match: `${c.metadata?.matchScore ?? 90}%`,
            interview: c.metadata?.interviewSlot || 'Scheduled',
            decision: c.status === 'PENDING_APPROVAL' ? 'Human Review' : c.status,
            remote: true,
          })));
        }
      })
      .catch(() => {});
  }, []);

  const decide = async (c, decision) => {
    if (c.remote) {
      try {
        await recruitmentService.submitCandidateDecision(c.id, decision.toUpperCase());
      } catch {}
    }
    setCandidates((prev) => prev.map((x) => (x.id === c.id ? { ...x, decision } : x)));
    actions.toast?.(`Candidate ${decision}`);
  };

  return (
    <div className="view active"><div className="view-body">
      <DomainHeader
        title="Recruitment & Hiring Dashboard"
        subtitle="Job description generation, resume parsing, candidate matching, interview scheduling & mandatory human hiring sign-off"
        tabs={REC_TABS}
        activeTab={tab}
        onTab={setTab}
      />
      <KpiGrid items={[
        { label: 'Active Job Openings', value: 4 },
        { label: 'Parsed Resumes', value: 68 },
        { label: 'Scheduled Interviews', value: 9 },
        { label: 'Awaiting Human Decision', value: candidates.filter((c) => c.decision === 'Human Review').length },
      ]} />
      <div className="card">
        <div className="card-h"><h2>Candidate Pipeline (Human-in-the-Loop Hiring Gate)</h2></div>
        <div className="card-b" style={{ padding: 0 }}>
          <table className="tbl">
            <thead><tr><th>Candidate</th><th>Role</th><th>AI Match Score</th><th>Interview Slot</th><th>Status</th><th>Human Hiring Decision</th></tr></thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b></td>
                  <td>{c.role}</td>
                  <td>{c.match}</td>
                  <td>{c.interview}</td>
                  <td><StatusPill status={c.decision} /></td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button className="btn sm primary" onClick={() => decide(c, 'Approved')}>Approve Offer</button>
                    <button className="btn sm" onClick={() => decide(c, 'Rejected')}>Reject</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div></div>
  );
}
