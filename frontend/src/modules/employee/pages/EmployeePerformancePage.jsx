import React from 'react';
import { useStore } from '../../../store.jsx';
import { Page, Section, Empty, StatCard } from '../../../shared/components/ui.jsx';
import IC from '../../../components.jsx';
import { usePerformanceStats } from '../hooks/useEmployeeOps.js';

/**
 * EMPLOYEE → Performance: statistics computed from your real engagement
 * history. No synthetic scores — if there is no data, the panel says so.
 */
export default function EmployeePerformancePage() {
  const { state } = useStore();
  const requests = state.serviceRequests || [];
  const stats = usePerformanceStats(requests);

  return (
    <Page
      title="Performance"
      subtitle="Throughput and SLA reliability derived from the engagements visible to your account."
    >
      <div className="grid g-stats">
        <StatCard icon={IC.inbox} icBg="var(--primary-soft)" icColor="var(--primary)" val={stats.total} label="Engagements seen" />
        <StatCard icon={IC.check} icBg="var(--success-soft)" icColor="var(--success)" val={stats.completed} label="Completed" />
        <StatCard icon={IC.clock} icBg="var(--success-soft)" icColor="var(--success)" val={stats.completionRate + '%'} label="Completion rate" />
        <StatCard icon={IC.alert} icBg="var(--danger-soft)" icColor="var(--danger)" val={stats.overdue} label="Overdue (open)" />
      </div>

      <Section title="How these numbers are computed">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, display: 'grid', gap: 6 }}>
          <li><b>Engagements seen</b> — every service request your role can access in this tenant.</li>
          <li><b>Completed</b> — requests whose workflow status is COMPLETED.</li>
          <li><b>Completion rate</b> — completed ÷ total, rounded.</li>
          <li><b>Overdue</b> — open requests whose SLA due date has already passed.</li>
        </ul>
        {!stats.total && (
          <div style={{ marginTop: 10 }}>
            <Empty>No engagement data yet — stats appear as work flows through your department.</Empty>
          </div>
        )}
      </Section>
    </Page>
  );
}
