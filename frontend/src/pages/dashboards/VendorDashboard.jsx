import React from 'react';
import { RoleDashboardShell } from './RoleDashboardShell.jsx';
export default function VendorDashboard() { return <RoleDashboardShell roleTitle='Vendor Partner & Payout Portal' roleCode='VENDOR' allowedActions={['CREATE_SERVICE_REQUEST']} />; }