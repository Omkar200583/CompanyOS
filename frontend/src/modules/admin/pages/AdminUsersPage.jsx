import React from 'react';
import { Page } from '../../../shared/components/ui.jsx';
import { StaffTable } from '../components/StaffTable.jsx';

/** Admin → User Management: every account in the tenant. */
export default function AdminUsersPage() {
  return (
    <Page
      title="User Management"
      subtitle="All accounts in the CompanyOS tenant — admins, managers, employees and viewers. Role changes and status toggles are enforced server-side by the backend."
    >
      <StaffTable title="All users" allowCreate createLabel="User account created" />
    </Page>
  );
}
