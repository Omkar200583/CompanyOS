import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StoreProvider } from '../src/store.jsx';
import { setToken } from '../src/api.js';
import App from '../src/App.jsx';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('CompanyOS React Workspace & RBAC Views', () => {
  it('renders auth landing gate when unauthenticated and supports login into workspace', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      const u = String(url);
      if (u.endsWith('/auth/login') && opts?.method === 'POST') {
        return jsonResponse({
          ok: true,
          token: 'tok-admin',
          user: { id: 'u1', name: 'Asha Rao', email: 'asha@acme.in', role: 'admin', companyId: 'c1' },
        });
      }
      if (u.endsWith('/auth/me')) {
        return jsonResponse({
          ok: true,
          user: { id: 'u1', name: 'Asha Rao', email: 'asha@acme.in', role: 'admin', companyId: 'c1' },
        });
      }
      if (u.includes('/invoices')) return jsonResponse({ ok: true, invoices: [] });
      if (u.includes('/approvals')) return jsonResponse({ ok: true, approvals: [] });
      if (u.includes('/agents/executions')) return jsonResponse({ ok: true, executions: [] });
      if (u.includes('/agents/status')) return jsonResponse({ ok: true, status: 'healthy', engineReachable: true });
      if (u.includes('/policies')) return jsonResponse({ ok: true, policies: [] });
      if (u.includes('/companies/current')) return jsonResponse({ ok: true, company: { id: 'c1', name: 'Acme Pvt Ltd' } });
      if (u.includes('/audit-logs')) return jsonResponse({ ok: true, logs: [] });
      if (u.includes('/users')) return jsonResponse({ ok: true, users: [] });
      return jsonResponse({ ok: true });
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <StoreProvider>
          <App />
        </StoreProvider>
      </MemoryRouter>
    );

    const signInTrigger = await screen.findByRole('button', { name: /Sign in/i });
    fireEvent.click(signInTrigger);

    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'asha@acme.in' } });
    fireEvent.change(screen.getByPlaceholderText(/••••••••|••••/), { target: { value: 'Passw0rd!123' } });
    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    await waitFor(() => {
      expect(screen.getByText('Company command center')).toBeInTheDocument();
      expect(screen.getByText('User Management')).toBeInTheDocument();
      expect(screen.getByText('Audit Logs')).toBeInTheDocument();
    });
  });

  it('hides admin-only Team, Audit Timeline, and Upload actions for viewer role', async () => {
    setToken('tok-viewer');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.endsWith('/auth/me')) {
        return jsonResponse({
          ok: true,
          user: { id: 'u2', name: 'Vikram Auditor', email: 'vikram@acme.in', role: 'viewer', companyId: 'c1' },
        });
      }
      if (u.includes('/invoices')) return jsonResponse({ ok: true, invoices: [] });
      if (u.includes('/approvals')) return jsonResponse({ ok: true, approvals: [] });
      if (u.includes('/agents/executions')) return jsonResponse({ ok: true, executions: [] });
      if (u.includes('/agents/status')) return jsonResponse({ ok: true, status: 'healthy', engineReachable: true });
      if (u.includes('/policies')) return jsonResponse({ ok: true, policies: [] });
      if (u.includes('/companies/current')) return jsonResponse({ ok: true, company: { id: 'c1', name: 'Acme Pvt Ltd' } });
      return jsonResponse({ ok: true });
    });

    render(
      <MemoryRouter initialEntries={['/app/overview']}>
        <StoreProvider>
          <App />
        </StoreProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Dashboard Overview')).toBeInTheDocument();
    });
    expect(screen.queryByText('Team')).not.toBeInTheDocument();
    expect(screen.queryByText('Audit Timeline')).not.toBeInTheDocument();
    expect(screen.queryByText('Invoice Upload')).not.toBeInTheDocument();
  });
});
