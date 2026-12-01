import React from 'react';
import { RoleDashboardShell } from './RoleDashboardShell.jsx';
export default function AdminDashboard() { return <RoleDashboardShell roleTitle='Firm Admin Control Center' roleCode='ADMIN' allowedActions={['CREATE_SERVICE_REQUEST', 'APPROVE']} />; }