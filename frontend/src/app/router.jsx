import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { useStore } from '../store.jsx';
import { assistantFallback } from '../shared/utilities/assistantBridge.js';
import Toast from '../shared/components/Toast.jsx';
import '../shared/styles/app-shell.css';
import { ForgotPasswordPage, ResetPasswordPage } from '../shared/components/PasswordRecovery.jsx';
import { VerifyEmailPage, AcceptInvitationPage } from '../shared/components/EmailAccountActions.jsx';
import ChatbotWidget from '../components/chatbot/ChatbotWidget.jsx';

import AdminApp from '../modules/admin/index.jsx';
import CustomerApp from '../modules/customer/index.jsx';
import EmployeeApp from '../modules/employee/index.jsx';
import ManagerApp from '../modules/manager/index.jsx';
import VendorApp from '../modules/vendor/index.jsx';

/**
 * The five independent role applications, each with its own base route,
 * layouts, auth screens and pages. They share the CompanyOS backend, the
 * central API client and low-level UI primitives — nothing else.
 */
const APP_ROOTS = {
  admin: AdminApp,
  user: CustomerApp,
  employee: EmployeeApp,
  manager: ManagerApp,
  vendor: VendorApp,
};

/** Shell for any /admin /user /employee /manager /vendor path. */
export function WorkspaceShell({ app }) {
  const { state } = useStore();
  const AppRoot = APP_ROOTS[app];
  if (!AppRoot) return null;
  return (
    <>
      {/* The parent route gives each application's internal <Routes> the
          /<app>/* context its relative route paths resolve against. */}
      <Routes>
        <Route path={`/${app}/*`} element={<AppRoot />} />
      </Routes>
      <ChatbotWidget user={state.user} fallbackAnswer={assistantFallback(state)} />
      <Toast />
    </>
  );
}

/** Top-level route table: role applications first, legacy shell catches the rest. */
export default function CompanyRouter({ children }) {
  return (
    <Routes>
      <Route path="/admin/*" element={<WorkspaceSlot app="admin" />} />
      <Route path="/user/*" element={<WorkspaceSlot app="user" />} />
      <Route path="/employee/*" element={<WorkspaceSlot app="employee" />} />
      <Route path="/manager/*" element={<WorkspaceSlot app="manager" />} />
      <Route path="/vendor/*" element={<WorkspaceSlot app="vendor" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
      <Route path="*" element={children} />
    </Routes>
  );
}

function WorkspaceSlot({ app }) {
  return <WorkspaceShell app={app} />;
}
