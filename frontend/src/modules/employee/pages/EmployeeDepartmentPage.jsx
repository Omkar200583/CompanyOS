import React from 'react';
import { useDepartments } from '../../../hooks/useDepartments.js';
import { DepartmentsCatalogView } from '../../../components/departments/DepartmentsUI.jsx';

/**
 * EMPLOYEE → Department Workspace: the ten verticals with live services and
 * department cases. Purchases are hidden here (onBuy omitted) — buying is a
 * customer-portal action; this view is for context and case tracking.
 */
export default function EmployeeDepartmentPage() {
  const ctl = useDepartments();
  return (
    <div className="co-page">
      <DepartmentsCatalogView ctl={ctl} />
    </div>
  );
}
