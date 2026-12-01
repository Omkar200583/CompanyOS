import React from 'react';
import { Page } from '../../../shared/components/ui.jsx';
import { StaffTable } from '../components/StaffTable.jsx';

/** Admin → Manager Management: manager accounts (admin-created or admin-approved). */
export default function AdminManagersPage() {
  return (
    <Page
      title="Manager Management"
      subtitle="Department managers. Create accounts here, or approve manager sign-ups under Access Requests."
    >
      <StaffTable title="Managers" roles={['manager']} allowCreate createRole="manager" createLabel="Manager account created" />
    </Page>
  );
}
