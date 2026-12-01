import React from 'react';
import StaffRegister from '../../../shared/components/StaffRegister.jsx';
import IC from '../../../components.jsx';

/** MANAGER sign-up: request manager access to an existing firm. */
export default function ManagerRegister() {
  return (
    <StaffRegister
      app="manager"
      personaKey="MANAGER"
      title="Manager sign up"
      brandSub="Request manager access"
      intro="Join your firm's operations team. Your firm admin confirms the manager role."
      icon={IC.activity}
      accent="#7C3AED"
      gradient="linear-gradient(135deg,#7C3AED,#2563EB)"
      emailPlaceholder="manager@yourfirm.in"
      roleOptions={[{ value: 'manager', label: 'Manager' }]}
    />
  );
}
