import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useStore } from './store.jsx';
import { TITLES, canSee, canUpload, pendingApprovals } from './format.js';
import IC from './components.jsx';

import Landing from './views/auth.jsx';
import { Overview, InvoiceInbox, InvoiceUpload, InvoiceDetails } from './views/operations.jsx';
import { WorkflowMonitor, ExecutionDetail } from './views/workflow.jsx';
import { Exceptions, Approvals, Analytics, Vendors } from './views/finance.jsx';
import { CommandCenter, Assistant } from './views/intel.jsx';
import { Policies, Team, Audit, Settings } from './views/admin.jsx';
import { FirmPhase3Page, ClientPortalWithPhase3 } from './views/phase3/phase3-pages';
import { FirmEngagementsView } from './views/engagements.jsx';
import { ExpertWorkbenchView } from './views/workbench.jsx';
import { NotificationsView } from './views/notifications.jsx';
import { ForgotPasswordPage, ResetPasswordPage } from './shared/components/PasswordRecovery.jsx';
import { BillingLedgerView } from './views/billing-ledger.jsx';
import RoleDashboardsHub from './pages/dashboards/RoleDashboardsHub.jsx';
import DepartmentsPage from './views/departments.jsx';
import CustomerWorkspace from './modules/customer/CustomerWorkspace.jsx';
import AdminWorkspace from './modules/admin/AdminWorkspace.jsx';
import EmployeeWorkspace from './modules/employee/EmployeeWorkspace.jsx';
import ManagerWorkspace from './modules/manager/ManagerWorkspace.jsx';
import VendorWorkspace from './modules/vendor/VendorWorkspace.jsx';
import { RoleWorkspaceGuard } from './components/layout/RoleGuards.jsx';
import { WorkspaceShell } from './app/router.jsx';
import ChatbotWidget from './components/chatbot/ChatbotWidget.jsx';
import Toast from './shared/components/Toast.jsx';
import { personaFor, homeFor } from './modules/roles.js';
import { assistantFallback } from './shared/utilities/assistantBridge.js';

import AdminPlatformDashboard from './pages/admin/AdminDashboard.jsx';
import {
  AdminCompaniesPage,
  AdminUsersPage,
  AdminAgentsPage,
  AdminServicesPage,
  AdminApprovalsPage,
  AdminBillingPage,
  AdminSystemMonitoringPage,
} from './pages/admin/AdminSubPages.jsx';
import ClientPortalDashboard from './pages/client/ClientDashboard.jsx';
import {
  ClientMyServicesPage,
  ClientDocumentsPage,
  ClientRequestsPage,
  ClientPaymentsPage,
  ClientReportsPage,
} from './pages/client/ClientSubPages.jsx';
import OperationsControlDashboard from './pages/operations/OperationsDashboard.jsx';
import {
  ActiveJobsPage,
  OpsWorkflowMonitorPage,
  TaskManagementPage,
  HumanReviewPage,
} from './pages/operations/OperationsSubPages.jsx';
import FinanceServiceDashboard from './pages/finance/FinanceDashboard.jsx';
import TaxServiceDashboard from './pages/tax/TaxDashboard.jsx';
import ComplianceServiceDashboard from './pages/compliance/ComplianceDashboard.jsx';
import InsuranceServiceDashboard from './pages/insurance/InsuranceDashboard.jsx';
import RecruitmentServiceDashboard from './pages/recruitment/RecruitmentDashboard.jsx';
import SupportServiceDashboard from './pages/support/SupportDashboard.jsx';

const NAV = [
  {
    group: 'My workspace',
    items: [
      ['overview', 'Dashboard', IC.dashboard, null, null],
      ['role-dashboards', 'Role Dashboards (5)', IC.users, null, ['admin']],
      ['departments', 'Service Departments', IC.briefcase, null, null],
      ['portal', 'Client Portal', IC.inbox, null, null],
    ],
  },
  {
    group: 'Business Dashboards',
    items: [
      ['domain/admin', 'Admin Dashboard', IC.shield, null, ['admin']],
      ['domain/client', 'Client Dashboard', IC.users, null, null],
      ['domain/operations', 'Operations Control', IC.activity, null, ['admin', 'manager']],
      ['domain/finance', 'Finance Dashboard', IC.chart, null, null],
      ['domain/tax', 'Tax Dashboard', IC.list, null, null],
      ['domain/compliance', 'Compliance Dashboard', IC.checkSquare, null, null],
      ['domain/insurance', 'Insurance Claims', IC.inbox, null, null],
      ['domain/recruitment', 'Recruitment Dashboard', IC.users, null, null],
      ['domain/support', 'Customer Support', IC.chat, null, null],
    ],
  },
  {
    group: 'Operations',
    items: [
      ['phase3', 'Client Value & Operations', IC.chart, null, ['admin', 'manager', 'accountant']],
      ['engagements', 'Client Engagements', IC.users, null, ['admin', 'manager']],
      ['workbench', 'Expert Workbench', IC.shield, null, ['admin', 'manager', 'reviewer', 'EXPERT_REVIEWER']],
      ['notifications', 'Alerts & SLA', IC.bell || IC.inbox, 'notificationsBadge', null],
      ['billing', 'Billing Ledger', IC.receipt || IC.card, null, null],
      ['command', 'AI Command Center', IC.cpu, null, null],
      ['workflow', 'Workflow Monitor', IC.activity, null, null],
      ['invoices', 'Invoice Inbox', IC.inbox, null, null],
      ['upload', 'Invoice Upload', IC.upload, null, ['admin', 'manager', 'accountant']],
      ['exceptions', 'Exceptions & Compliance', IC.shield, null, null],
      ['approvals', 'Approval Workspace', IC.checkSquare, 'approvalsBadge', null],
    ],
  },
  {
    group: 'Intelligence',
    items: [
      ['analytics', 'Financial Analytics', IC.chart, null, null],
      ['vendors', 'Vendor Intelligence', IC.building, null, null],
      ['assistant', 'AI Assistant', IC.chat, null, null],
    ],
  },
  {
    group: 'Administration',
    items: [
      ['policies', 'Finance Policies', IC.list, null, null],
      ['team', 'Team', IC.users, null, ['admin']],
      ['audit', 'Audit Timeline', IC.list, null, ['admin', 'manager']],
      ['settings', 'Settings', IC.settings, null, null],
    ],
  },
];

function Splash() {
  return (
    <div className="gate">
      <div className="brand" style={{ padding: '0 0 26px' }}>
        <span className="logo">{IC.zap}</span>
        <div>
          <b>CompanyOS</b>
          <small>AI Finance Command Center</small>
        </div>
      </div>
      <div className="auth-card">
        <h2>CompanyOS</h2>
        <div className="sub">Connecting to the backend...</div>
        <div className="skeleton" style={{ width: '70%', marginTop: 14 }} />
        <div className="skeleton" style={{ width: '45%', marginTop: 8 }} />
      </div>
    </div>
  );
}

function Sidebar({ open, close, activeView }) {
  const { state, actions } = useStore();
  const role = (state.user && state.user.role) || 'viewer';
  const pending = pendingApprovals(state.approvals).length;
  const unreadNotifications = Number(state.unreadNotifications || 0);
  const navigate = useNavigate();
  const loc = useLocation();
  const go = (v) => {
    navigate('/app/' + v);
    close();
  };
  return (
    <>
      <aside className={`sidebar${open ? ' open' : ''}`} aria-label="Main navigation">
        <div className="brand">
          <span className="logo" aria-hidden="true">{IC.zap}</span>
          <div>
            <b>CompanyOS</b>
            <small>Full-Stack AI Firm</small>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((g) => (
            <React.Fragment key={g.group}>
              <div className="nav-label">{g.group}</div>
              {g.items
                .filter((it) => !it[4] || it[4].includes(role))
                .map(([view, label, icon, badge]) => {
                  const targetPath = `/app/${view}`;
                  const isActive =
                    loc.pathname === targetPath ||
                    loc.pathname.startsWith(`${targetPath}/`) ||
                    (view === 'workflow' && loc.pathname.startsWith('/app/executions/'));
                  const persona = personaFor(state.user);
                  return (
                    <React.Fragment key={view}>
                      {view === 'role-dashboards' && persona && (
                        <button
                          className={`workspace-nav${loc.pathname === persona.home ? ' active' : ''}`}
                          onClick={() => {
                            navigate(persona.home);
                            close();
                          }}
                        >
                          {IC.zap}
                          My {persona.label} workspace
                        </button>
                      )}
                      <button
                        className={`${view === 'approvals' ? 'approvals-nav' : ''}${isActive ? ' active' : ''}`.trim()}
                        onClick={() => go(view)}
                      >
                        {icon}
                        {label}
                        {badge === 'approvalsBadge' && pending > 0 && <span className="count">{pending}</span>}
                        {badge === 'notificationsBadge' && unreadNotifications > 0 && (
                          <span className="count">{unreadNotifications}</span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
            </React.Fragment>
          ))}
        </nav>
        <div className="side-foot">
          <span className="avatar">
            {((state.user && state.user.name) || '?')
              .split(' ')
              .map((x) => x[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()}
          </span>
          <div className="who">
            <b>{(state.user && state.user.name) || '-'}</b>
            <small>{role}</small>
          </div>
          <button
            className="icon-btn"
            title="Toggle dark / light"
            aria-label="Toggle theme"
            onClick={() => actions.setTheme(state.ui.theme === 'dark' ? 'light' : 'dark')}
          >
            {state.ui.theme === 'dark' ? IC.sun : IC.moon}
          </button>
        </div>
      </aside>
      <div className={`backdrop${open ? ' show' : ''}`} onClick={close} />
    </>
  );
}

export default function App() {
  const { state, refreshAll } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const loc = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [loc.pathname]);

  if (!state.booted) return <><Splash /><Toast /></>;

  // The five independent role applications own their routes, layouts and
  // auth screens; the guards inside them handle authentication and role
  // validation. Every other path falls through to the legacy shell below.
  // /customer is the Customer portal; it is served by the /user application.
  if (/^\/customer(\/|$)/.test(loc.pathname)) {
    return <Navigate to={loc.pathname.replace(/^\/customer/, '/user') + loc.search} replace />;
  }
  const roleAppMatch = loc.pathname.match(/^\/(admin|user|employee|manager|vendor)(\/|$)/);
  if (roleAppMatch) return <WorkspaceShell app={roleAppMatch[1]} />;

  // Account recovery works signed-out and for accounts that have no portal of their own.
  if (/^\/forgot-password\/?$/.test(loc.pathname)) return <ForgotPasswordPage />;
  if (/^\/reset-password\/?$/.test(loc.pathname)) return <ResetPasswordPage />;

  if (!state.connected || state.needsCompany) {
    return (
      <>
        <Routes>
          <Route path="*" element={<Landing />} />
        </Routes>
        <Toast />
      </>
    );
  }

  const seg = loc.pathname.replace(/^\/app\/?/, '');
  const view = seg.split('/')[0] || 'overview';
  const workspaceMatch = loc.pathname.match(/^\/app\/workspace\/([a-z]+)/);
  const title =
    workspaceMatch
      ? { customer: 'Customer Workspace', admin: 'Admin Control Center', employee: 'Employee Workspace', manager: 'Manager Workspace', vendor: 'Vendor Workspace' }[workspaceMatch[1]] || 'Workspace'
      : view === 'role-dashboards' ? 'Role Dashboards' :
    view === 'departments' ? 'Service Departments' :
    seg.startsWith('domain/admin') ? 'CompanyOS Admin Dashboard' :
    seg.startsWith('domain/client') ? 'Client Service Portal' :
    seg.startsWith('domain/operations') ? 'Operations Control Center' :
    seg.startsWith('domain/finance') ? 'Finance & Accounting Dashboard' :
    seg.startsWith('domain/tax') ? 'Tax Preparation Dashboard' :
    seg.startsWith('domain/compliance') ? 'Compliance Dashboard' :
    seg.startsWith('domain/insurance') ? 'Insurance Claims Dashboard' :
    seg.startsWith('domain/recruitment') ? 'Recruitment Dashboard' :
    seg.startsWith('domain/support') ? 'Customer Support Dashboard' :
    view === 'phase3' ? 'Client Value & Operations' : view === 'invoices' && seg.includes('/')
      ? 'Invoice Details'
      : view === 'executions'
        ? 'Agent Execution Details'
        : TITLES[view] || 'CompanyOS';
  const role = (state.user && state.user.role) || 'viewer';

  return (
    <div className="app">
      <Sidebar open={menuOpen} close={() => setMenuOpen(false)} activeView={view} />
      <div className="shell">
        <header className="topbar">
          <button
            id="hamburger"
            className="icon-btn"
            aria-label="Open menu"
            style={{ color: 'var(--muted)' }}
            onClick={() => setMenuOpen(true)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
          <h1>{title}</h1>
          <span className="chip live keep">
            <span className="dot" />
            LIVE API
          </span>
          <button
            className="icon-btn"
            title="Refresh data"
            aria-label="Refresh data"
            style={{ color: 'var(--muted)', border: '1px solid var(--border)', background: 'var(--surface)' }}
            onClick={async () => {
              await refreshAll();
            }}
          >
            {IC.refresh}
          </button>
          {canUpload(role) && (
            <button id="uploadBtn" className="btn primary sm" onClick={() => navigate('/app/upload')}>
              {IC.upload}
              <span className="lbl">Upload invoice</span>
            </button>
          )}
        </header>
        <main>
          <Routes>
            <Route path="/app/overview" element={<Overview />} />
            <Route path="/app/role-dashboards" element={state.user?.role === 'admin' ? <RoleDashboardsHub /> : <Navigate to={homeFor(state.user)} replace />} />
            <Route
              path="/app/workspace/customer"
              element={
                <RoleWorkspaceGuard path="/app/workspace/customer" user={state.user} booted={state.booted} connected={state.connected}>
                  <CustomerWorkspace />
                </RoleWorkspaceGuard>
              }
            />
            <Route
              path="/app/workspace/admin"
              element={
                <RoleWorkspaceGuard path="/app/workspace/admin" user={state.user} booted={state.booted} connected={state.connected}>
                  <AdminWorkspace />
                </RoleWorkspaceGuard>
              }
            />
            <Route
              path="/app/workspace/employee"
              element={
                <RoleWorkspaceGuard path="/app/workspace/employee" user={state.user} booted={state.booted} connected={state.connected}>
                  <EmployeeWorkspace />
                </RoleWorkspaceGuard>
              }
            />
            <Route
              path="/app/workspace/manager"
              element={
                <RoleWorkspaceGuard path="/app/workspace/manager" user={state.user} booted={state.booted} connected={state.connected}>
                  <ManagerWorkspace />
                </RoleWorkspaceGuard>
              }
            />
            <Route
              path="/app/workspace/vendor"
              element={
                <RoleWorkspaceGuard path="/app/workspace/vendor" user={state.user} booted={state.booted} connected={state.connected}>
                  <VendorWorkspace />
                </RoleWorkspaceGuard>
              }
            />
            <Route path="/app/departments" element={<DepartmentsPage />} />
            <Route path="/app/domain/admin" element={<AdminPlatformDashboard />} />
            <Route path="/app/domain/admin/companies" element={<AdminCompaniesPage />} />
            <Route path="/app/domain/admin/users" element={<AdminUsersPage />} />
            <Route path="/app/domain/admin/agents" element={<AdminAgentsPage />} />
            <Route path="/app/domain/admin/services" element={<AdminServicesPage />} />
            <Route path="/app/domain/admin/approvals" element={<AdminApprovalsPage />} />
            <Route path="/app/domain/admin/billing" element={<AdminBillingPage />} />
            <Route path="/app/domain/admin/monitoring" element={<AdminSystemMonitoringPage />} />
            <Route path="/app/domain/client" element={<ClientPortalDashboard />} />
            <Route path="/app/domain/client/services" element={<ClientMyServicesPage />} />
            <Route path="/app/domain/client/documents" element={<ClientDocumentsPage />} />
            <Route path="/app/domain/client/requests" element={<ClientRequestsPage />} />
            <Route path="/app/domain/client/payments" element={<ClientPaymentsPage />} />
            <Route path="/app/domain/client/reports" element={<ClientReportsPage />} />
            <Route path="/app/domain/operations" element={<OperationsControlDashboard />} />
            <Route path="/app/domain/operations/jobs" element={<ActiveJobsPage />} />
            <Route path="/app/domain/operations/workflows" element={<OpsWorkflowMonitorPage />} />
            <Route path="/app/domain/operations/tasks" element={<TaskManagementPage />} />
            <Route path="/app/domain/operations/review" element={<HumanReviewPage />} />
            <Route path="/app/domain/finance/*" element={<FinanceServiceDashboard />} />
            <Route path="/app/domain/tax/*" element={<TaxServiceDashboard />} />
            <Route path="/app/domain/compliance/*" element={<ComplianceServiceDashboard />} />
            <Route path="/app/domain/insurance/*" element={<InsuranceServiceDashboard />} />
            <Route path="/app/domain/recruitment/*" element={<RecruitmentServiceDashboard />} />
            <Route path="/app/domain/support/*" element={<SupportServiceDashboard />} />
            <Route path="/app/phase3" element={<FirmPhase3Page />} />
            <Route path="/app/portal" element={<ClientPortalWithPhase3 />} />
            <Route path="/app/engagements" element={<FirmEngagementsView />} />
            <Route path="/app/workbench" element={<ExpertWorkbenchView />} />
            <Route path="/app/notifications" element={<NotificationsView />} />
            <Route path="/app/billing" element={<BillingLedgerView />} />
            <Route path="/app/command" element={<CommandCenter />} />
            <Route path="/app/workflow" element={<WorkflowMonitor />} />
            <Route path="/app/executions/:id" element={<ExecutionDetail />} />
            <Route path="/app/invoices" element={<InvoiceInbox />} />
            <Route path="/app/invoices/:id" element={<InvoiceDetails />} />
            <Route path="/app/upload" element={<InvoiceUpload />} />
            <Route path="/app/exceptions" element={<Exceptions />} />
            <Route path="/app/approvals" element={<Approvals />} />
            <Route path="/app/analytics" element={<Analytics />} />
            <Route path="/app/vendors" element={<Vendors />} />
            <Route path="/app/assistant" element={<Assistant />} />
            <Route path="/app/policies" element={<Policies />} />
            <Route path="/app/team" element={<Team />} />
            <Route path="/app/audit" element={<Audit />} />
            <Route path="/app/settings" element={<Settings />} />
            <Route
              path="*"
              element={
                <Navigate
                  to={homeFor(state.user)}
                  replace
                />
              }
            />
          </Routes>
        </main>
      </div>
      <ChatbotWidget user={state.user} fallbackAnswer={assistantFallback(state)} />
      <Toast />
    </div>
  );
}