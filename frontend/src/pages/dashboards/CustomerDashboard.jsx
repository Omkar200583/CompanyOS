import React from 'react';
import { RoleDashboardShell } from './RoleDashboardShell.jsx';
export default function CustomerDashboard() { return <RoleDashboardShell roleTitle='Customer Service Portal' roleCode='CLIENT' allowedActions={['CREATE_SERVICE_REQUEST']} />; }