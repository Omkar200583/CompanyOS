import React, { useState } from 'react';
import CustomerDashboard from './CustomerDashboard.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import EmployeeDashboard from './EmployeeDashboard.jsx';
import ManagerDashboard from './ManagerDashboard.jsx';
import VendorDashboard from './VendorDashboard.jsx';

const TABS = [
  { id: 'CUSTOMER', label: 'Customer Dashboard', Comp: CustomerDashboard },
  { id: 'ADMIN', label: 'Admin Dashboard', Comp: AdminDashboard },
  { id: 'EMPLOYEE', label: 'Employee Dashboard', Comp: EmployeeDashboard },
  { id: 'MANAGER', label: 'Manager Dashboard', Comp: ManagerDashboard },
  { id: 'VENDOR', label: 'Vendor Dashboard', Comp: VendorDashboard },
];

export default function RoleDashboardsHub() {
  const [activeTab, setActiveTab] = useState('CUSTOMER');
  const current = TABS.find((t) => t.id === activeTab) || TABS[0];
  const ActiveComp = current.Comp;

  return (
    <div style={{ background: '#fff', color: '#111', minHeight: '100%' }}>
      <div style={{ maxWidth: '1100px', margin: '16px auto 0', padding: '0 16px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {TABS.map((t) => {
          const selected = t.id === activeTab;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              style={{
                border: '1px solid #111',
                background: selected ? '#111' : '#fff',
                color: selected ? '#fff' : '#111',
                padding: '8px 12px',
                cursor: 'pointer',
                fontWeight: selected ? 600 : 400,
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <ActiveComp />
    </div>
  );
}