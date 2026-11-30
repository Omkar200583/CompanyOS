import React from 'react';
import { RoleDashboardShell } from './RoleDashboardShell.jsx';
export default function ManagerDashboard() { return <RoleDashboardShell roleTitle='Department Manager & SLA Console' roleCode='MANAGER' allowedActions={['CREATE_SERVICE_REQUEST', 'APPROVE']} />; }