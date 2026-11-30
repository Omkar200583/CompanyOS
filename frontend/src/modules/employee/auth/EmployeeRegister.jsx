import React from 'react';
import StaffRegister from '../../../shared/components/StaffRegister.jsx';
import IC from '../../../components.jsx';

/** EMPLOYEE sign-up: request accountant / expert-reviewer access to an existing firm. */
export default function EmployeeRegister() {
  return (
    <StaffRegister
      app="employee"
      personaKey="EMPLOYEE"
      title="Employee sign up"
      brandSub="Request employee access"
      intro="Join your firm's delivery team. Your firm admin confirms your role."
      icon={IC.briefcase}
      accent="#D97706"
      gradient="linear-gradient(135deg,#D97706,#EA580C)"
      emailPlaceholder="you@yourfirm.in"
      roleOptions={[
        { value: 'accountant', label: 'Accountant' },
        { value: 'EXPERT_REVIEWER', label: 'Expert reviewer' },
      ]}
    />
  );
}
