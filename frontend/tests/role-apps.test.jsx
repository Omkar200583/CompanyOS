import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StoreProvider } from '../src/store.jsx';
import App from '../src/App.jsx';

/**
 * Five independent role applications: independent login screens at their own
 * routes, strict role guards that only let a role into its own application,
 * per-application layouts and dashboards, and correct role-based redirects.
 */
function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockBackendFor(user) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
    const u = String(url);
    if (u.endsWith('/auth/me')) return jsonResponse({ ok: true, user });
    if (u.includes('/invoices')) return jsonResponse({ ok: true, invoices: [] });
    if (u.includes('/approvals')) return jsonResponse({ ok: true, approvals: [] });
    if (u.includes('/agents/executions')) return jsonResponse({ ok: true, executions: [] });
    if (u.includes('/agents/status')) return jsonResponse({ ok: true, status: 'healthy' });
    if (u.includes('/policies')) return jsonResponse({ ok: true, policies: [] });
    if (u.includes('/companies/current')) return jsonResponse({ ok: true, company: { id: 'c1', name: 'Zenith Associates' } });
    if (u.includes('/audit-logs')) return jsonResponse({ ok: true, logs: [] });
    if (u.includes('/users')) return jsonResponse({ ok: true, users: [] });
    if (u.includes('/notifications')) return jsonResponse({ ok: true, notifications: [], unreadCount: 0 });
    if (u.includes('/services/catalog')) return jsonResponse({ ok: true, services: [] });
    if (u.includes('/subscriptions')) return jsonResponse({ ok: true, subscriptions: [] });
    if (u.includes('/service-requests')) return jsonResponse({ ok: true, serviceRequests: [] });
    if (u.includes('/clients')) return jsonResponse({ ok: true, clients: [] });
    if (u.includes('/payments')) return jsonResponse({ ok: true, payments: [] });
    if (u.includes('/billing/ledger')) return jsonResponse({ ok: true, entries: [], summary: null });
    if (u.includes('/workbench/queue')) return jsonResponse({ ok: true, items: [] });
    if (u.includes('/departments')) return jsonResponse({ ok: true, cases: [] });
    if (u.includes('/sla/compliance')) return jsonResponse({ ok: true, sla: { slaCompliancePercent: 96 } });
    if (u.includes('/sla/policies')) return jsonResponse({ ok: true, policies: [] });
    if (u.includes('/escalations')) return jsonResponse({ ok: true, escalations: [] });
    if (u.includes('/vendor/')) return jsonResponse({ ok: true }, 404);
    return jsonResponse({ ok: true });
  });
}

function renderAt(path, user) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StoreProvider>
        <App />
      </StoreProvider>
    </MemoryRouter>,
  );
}

const USERS = {
  admin: { id: 'u1', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1' },
  client: { id: 'u2', name: 'Rohit Sharma', email: 'rohit@client.in', role: 'CLIENT_ADMIN', companyId: 'c1' },
  employee: { id: 'u3', name: 'Kiran Expert', email: 'kiran@firm.in', role: 'accountant', companyId: 'c1' },
  manager: { id: 'u4', name: 'Meera Iyer', email: 'meera@firm.in', role: 'manager', companyId: 'c1' },
  vendor: { id: 'u5', name: 'Vendor Partners', email: 'accounts@vendor.in', role: 'vendor', companyId: 'c1' },
};

describe('Five independent role applications', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('companyos-token', 'tok');
  });

  /* ---------- unauthenticated: each app shows ITS OWN login ---------- */
  it('renders the Admin application login at /admin/login when signed out', () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/admin/login');
    expect(screen.getByText('Administrator sign in')).toBeInTheDocument();
    expect(screen.getByText('CompanyOS Admin', { selector: 'b' })).toBeInTheDocument();
  });

  it('renders the Customer application login at /user/login when signed out', () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/user/login');
    expect(screen.getByText('Sign in to your service portal')).toBeInTheDocument();
    expect(screen.getByText('Register your business')).toBeInTheDocument();
  });

  it('renders the Employee application login at /employee/login when signed out', () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/employee/login');
    expect(screen.getByText('Employee sign in')).toBeInTheDocument();
  });

  it('renders the Manager application login at /manager/login when signed out', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/manager/login');
    expect(await screen.findByText('Manager sign in')).toBeInTheDocument();
  });

  it('renders the Vendor application login at /vendor/login when signed out', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/vendor/login');
    expect(await screen.findByText('Partner sign in')).toBeInTheDocument();
    expect(screen.getByText('Register interest')).toBeInTheDocument();
  });

  it('redirects an unauthenticated /admin/dashboard visit to the admin login', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/admin/dashboard');
    await waitFor(() => {
      expect(screen.getByText('Administrator sign in')).toBeInTheDocument();
    });
  });

  /* ---------- authenticated: each role owns its app ---------- */
  it('admin sees the Admin application dashboard with its own navigation', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/admin/dashboard', USERS.admin);
    expect(await screen.findByText('Company command center')).toBeInTheDocument();
    expect(screen.getByText('Admin application')).toBeInTheDocument();
    expect(screen.getByText('User Management')).toBeInTheDocument();
    expect(screen.getByText('AI Agents')).toBeInTheDocument();
    expect(screen.getByText('Audit Logs')).toBeInTheDocument();
    expect(screen.queryByText('Service marketplace')).not.toBeInTheDocument();
  });

  it('customer sees the Customer application dashboard with its own navigation', async () => {
    mockBackendFor(USERS.client);
    renderAt('/user/dashboard', USERS.client);
    expect(await screen.findByText(/Welcome back, Rohit/)).toBeInTheDocument();
    expect(screen.getByText('Customer application')).toBeInTheDocument();
    expect(screen.getByText('Service Catalog')).toBeInTheDocument();
    expect(screen.getAllByText('AI Assistant').length).toBeGreaterThan(0);
    expect(screen.getByText('My Orders')).toBeInTheDocument();
  });

  it('employee sees the Employee application dashboard with its own navigation', async () => {
    mockBackendFor(USERS.employee);
    renderAt('/employee/dashboard', USERS.employee);
    expect(await screen.findByText(/Good to see you, Kiran/)).toBeInTheDocument();
    expect(screen.getByText('Employee application')).toBeInTheDocument();
    expect(screen.getByText('My Tasks')).toBeInTheDocument();
    expect(screen.getByText('Document Verification')).toBeInTheDocument();
    expect(screen.getByText('Performance')).toBeInTheDocument();
  });

  it('manager sees the Manager application dashboard with its own navigation', async () => {
    mockBackendFor(USERS.manager);
    renderAt('/manager/dashboard', USERS.manager);
    expect(await screen.findByText('Manager Control Center')).toBeInTheDocument();
    expect(screen.getByText('Manager application')).toBeInTheDocument();
    expect(screen.getByText('Team Management')).toBeInTheDocument();
    expect(screen.getByText('SLA Management')).toBeInTheDocument();
    expect(screen.getAllByText('Escalations').length).toBeGreaterThan(0);
  });

  it('vendor sees the Vendor application dashboard with its own navigation', async () => {
    mockBackendFor(USERS.vendor);
    renderAt('/vendor/dashboard', USERS.vendor);
    expect(await screen.findByText('Vendor Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Vendor application')).toBeInTheDocument();
    expect(screen.getAllByText('Agreements').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Work Orders').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Invoice Submission').length).toBeGreaterThan(0);
  });

  /* ---------- strict role separation: wrong app redirects home ---------- */
  it('blocks a manager from the Admin application and redirects to /manager/dashboard', async () => {
    mockBackendFor(USERS.manager);
    renderAt('/admin/dashboard', USERS.manager);
    await waitFor(() => {
      expect(screen.getByText('Manager Control Center')).toBeInTheDocument();
    });
    expect(screen.queryByText('Company command center')).not.toBeInTheDocument();
    expect(screen.getByText('Manager application')).toBeInTheDocument();
  });

  it('blocks an admin from the Customer application and redirects to /admin/dashboard', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/user/dashboard', USERS.admin);
    await waitFor(() => {
      expect(screen.getByText('Company command center')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Welcome back, Rohit/)).not.toBeInTheDocument();
  });

  it('blocks a customer from the Employee application and redirects to /user/dashboard', async () => {
    mockBackendFor(USERS.client);
    renderAt('/employee/dashboard', USERS.client);
    await waitFor(() => {
      expect(screen.getByText(/Welcome back, Rohit/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Good to see you, Kiran/)).not.toBeInTheDocument();
  });

  it('landing page offers all five portals', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/');
    const expected = { 'Admin portal': '/admin/login', 'Customer portal': '/user/login', 'Manager portal': '/manager/login', 'Employee portal': '/employee/login', 'Vendor portal': '/vendor/login' };
    for (const [label, href] of Object.entries(expected)) {
      const link = (await screen.findByText(label)).closest('a');
      expect(link).not.toBeNull();
      expect(link.getAttribute('href')).toBe(href); // real route, not a #hash
    }
  });

  it('serves root-level forgot/reset password pages for accounts without a portal', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/forgot-password');
    expect(await screen.findByText('Reset your password')).toBeInTheDocument();
  });

  it('generic sign-in offers a Forgot password link', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/');
    fireEvent.click(await screen.findByRole('button', { name: /Sign in/i }));
    const link = await screen.findByText('Forgot password?');
    expect(link.getAttribute('href')).toBe('/forgot-password');
  });

  /* ---------- regressions reported from the running app ---------- */
  it('opens /app/billing without a runtime error (fmtMoney regression)', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/app/billing');
    expect(await screen.findByText(/Subscription Billing Ledger/i)).toBeInTheDocument();
  });

  it('does not loop on unknown /app/* paths such as /app/user; it lands on the role home', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/app/user');
    expect(await screen.findByText(/Company command center/i)).toBeInTheDocument();
  });

  it('serves the Customer portal at /customer by redirecting to /user', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/customer');
    expect(await screen.findByText('Sign in to your service portal')).toBeInTheDocument();
  });

  it('never requests a doubled /api/v1/api/v1 path for departments', async () => {
    const spy = mockBackendFor(USERS.admin);
    renderAt('/app/overview');
    await screen.findByText(/Dashboard/i, {}, { timeout: 3000 }).catch(() => {});
    const urls = spy.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('/api/v1/api/v1'))).toBe(false);
  });

  /* ---------- registration pages where permitted ---------- */
  it('shows the customer business registration page at /user/register', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/user/register');
    expect(await screen.findByText('Customer sign up')).toBeInTheDocument();
  });

  it('shows the vendor registration page at /vendor/register', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    renderAt('/vendor/register');
    expect(await screen.findByText('Register as a vendor partner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit registration' })).toBeInTheDocument();
    expect(screen.getByText(/onboarding is completed by the vendor management team/)).toBeInTheDocument();
  });

  it('offers sign-up pages for admin, manager and employee, linked from each login', async () => {
    localStorage.removeItem('companyos-token');
    mockBackendFor(null);
    for (const [app, heading] of [['admin', 'Administrator sign up'], ['manager', 'Manager sign up'], ['employee', 'Employee sign up']]) {
      const { unmount } = renderAt(`/${app}/register`);
      expect(await screen.findByText(heading)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/${app}/login`);
      unmount();
    }
    renderAt('/manager/login');
    expect(await screen.findByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/manager/register');
  });

  it('manager sign-up shows the backend error instead of a fake success', async () => {
    localStorage.removeItem('companyos-token');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ error: { code: 'NOT_FOUND', message: 'No firm named "Zenith" was found.' } }, 404));
    renderAt('/manager/register');
    await screen.findByText('Manager sign up');
    const boxes = screen.getAllByRole('textbox'); // name, email, firm, phone
    const [name, email, firm] = boxes;
    const pass = document.querySelector('input[type=password]');
    fireEvent.change(name, { target: { value: 'Meera Iyer' } });
    fireEvent.change(email, { target: { value: 'meera@firm.in' } });
    fireEvent.change(pass, { target: { value: 'password123' } });
    fireEvent.change(firm, { target: { value: 'Zenith' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/No firm named/)).toBeInTheDocument();
  });

  it('an admin session does not hijack the customer or vendor login pages', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/user/login', USERS.admin);
    expect(await screen.findByText('Sign in to your service portal')).toBeInTheDocument();
    expect(screen.getByText(/currently signed in as/i)).toBeInTheDocument();
  });

  it('a customer is kept out of the admin dashboard and sent to their own', async () => {
    mockBackendFor(USERS.client);
    renderAt('/admin/dashboard', USERS.client);
    expect(await screen.findByText(/Welcome back, Rohit/)).toBeInTheDocument();
  });

  /* ---------- the floating assistant is mounted inside the apps ---------- */
  it('mounts the chatbot assistant inside the role applications', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/admin/dashboard', USERS.admin);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open the CompanyOS assistant/i })).toBeInTheDocument();
    });
  });

  /* ---------- legacy compatibility preserved ---------- */
  it('still serves the legacy workspaces under /app/workspace/*', async () => {
    mockBackendFor(USERS.client);
    renderAt('/app/workspace/customer', USERS.client);
    expect(await screen.findByText('Customer workspace')).toBeInTheDocument();
  });

  it('still serves the legacy overview at /app/overview', async () => {
    mockBackendFor(USERS.admin);
    renderAt('/app/overview', USERS.admin);
    expect(await screen.findByText('Dashboard Overview')).toBeInTheDocument();
  });
});
