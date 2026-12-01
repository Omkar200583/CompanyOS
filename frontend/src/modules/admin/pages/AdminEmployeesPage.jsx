import React from 'react';
import { Page } from '../../../shared/components/ui.jsx';
import { StaffTable } from '../components/StaffTable.jsx';

/** Admin → Employee Management: accountant & reviewer accounts. */
export default function AdminEmployeesPage() {
  return (
    <Page
      title="Employee Management"
      subtitle="Firm staff who execute department work — accountants and reviewers. Employees sign in at /employee/login and only see the Employee application."
    >
      <StaffTable title="Employees" roles={['accountant', 'reviewer', 'EXPERT_REVIEWER']} allowCreate createRole="accountant" createLabel="Employee account created" />
    </Page>
  );
}
