import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StoreProvider } from '../src/store.jsx';
import App from '../src/App.jsx';

/**
 * Role workspace integration: each role lands on its own workspace after
 * login, role-guarded routes redirect outsiders, and the workspaces render
 * live API data (mocked at fetch level, real component tree).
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

describe('Role workspaces', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('companyos-token', 'tok');
  });

  it('CLIENT_ADMIN lands on the customer workspace with services, requests and payments tabs', async () => {
    mockBackendFor({ id: 'u1', name: 'Rohit Sharma', email: 'rohit@client.in', role: 'CLIENT_ADMIN', companyId: 'c1' });
    renderAt('/app/workspace/customer', {
      id: 'u1', name: 'Rohit Sharma', email: 'rohit@client.in', role: 'CLIENT_ADMIN', companyId: 'c1',
    });

    expect(await screen.findByText('Customer workspace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Services' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Payments & invoices' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My requests' })).toBeInTheDocument();
  });

  it('admin lands on the admin control center with all admin sections', async () => {
    mockBackendFor({ id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1' });
    renderAt('/app/workspace/admin', {
      id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1',
    });

    expect(await screen.findByText('Admin control center')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revenue & payments' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AI agents' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Compliance' })).toBeInTheDocument();
  });

  it('accountant lands on the employee workspace with the expert queue', async () => {
    mockBackendFor({ id: 'u3', name: 'Kiran Expert', email: 'kiran@firm.in', role: 'accountant', companyId: 'c1' });
    renderAt('/app/workspace/employee', {
      id: 'u3', name: 'Kiran Expert', email: 'kiran@firm.in', role: 'accountant', companyId: 'c1',
    });

    expect(await screen.findByText('Employee workspace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assigned tasks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deadlines' })).toBeInTheDocument();
  });

  it('manager lands on the manager workspace with team and SLA sections', async () => {
    mockBackendFor({ id: 'u4', name: 'Meera Manager', email: 'meera@firm.in', role: 'manager', companyId: 'c1' });
    renderAt('/app/workspace/manager', {
      id: 'u4', name: 'Meera Manager', email: 'meera@firm.in', role: 'manager', companyId: 'c1',
    });

    expect(await screen.findByText('Manager workspace')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Team' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'SLA' })).toBeInTheDocument();
  });

  it('blocks an accountant from the admin workspace and redirects to the employee workspace', async () => {
    mockBackendFor({ id: 'u3', name: 'Kiran Expert', email: 'kiran@firm.in', role: 'accountant', companyId: 'c1' });
    renderAt('/app/workspace/admin', {
      id: 'u3', name: 'Kiran Expert', email: 'kiran@firm.in', role: 'accountant', companyId: 'c1',
    });

    // Guard redirects accountant away from /app/workspace/admin to their own home.
    await waitFor(() => {
      expect(screen.queryByText('Admin control center')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('Employee workspace')).toBeInTheDocument();
    });
  });

  it('shows the ten-department catalog on /app/departments', async () => {
    mockBackendFor({ id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1' });
    renderAt('/app/departments', {
      id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1',
    });

    expect(await screen.findByText('CompanyOS Service Departments')).toBeInTheDocument();
    expect(screen.getByText('Accounting & Bookkeeping')).toBeInTheDocument();
    expect(screen.getByText('GST & Compliance')).toBeInTheDocument();
    expect(screen.getByText('Vendor Management')).toBeInTheDocument();
    expect(screen.getByText('Client Management')).toBeInTheDocument();
    expect(screen.getByText('Request a department engagement')).toBeInTheDocument();
  });

  it('mounts the floating chatbot assistant for signed-in users', async () => {
    mockBackendFor({ id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1' });
    renderAt('/app/overview', {
      id: 'u2', name: 'Asha Rao', email: 'asha@firm.in', role: 'admin', companyId: 'c1',
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Open the CompanyOS assistant/i })).toBeInTheDocument();
    });
  });
});
