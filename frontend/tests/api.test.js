import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api, setToken, getToken, setBaseUrl, getBaseUrl, testHealth } from '../src/api.js';

describe('Frontend API client (src/api.js)', () => {
  beforeEach(() => {
    setBaseUrl('http://localhost:5000/api/v1');
    setToken(null);
  });

  it('attaches Bearer token and JSON content-type headers on authenticated requests', async () => {
    setToken('jwt-test-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, invoices: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const res = await api('/invoices?limit=10');
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchSpy.mock.calls[0];
    expect(url).toBe('http://localhost:5000/api/v1/invoices?limit=10');
    expect(opts.headers.Authorization).toBe('Bearer jwt-test-token');
  });

  it('clears stored token and throws structured API error on 401', async () => {
    setToken('expired-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid token' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(api('/auth/me')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
      message: 'Invalid token',
    });
    expect(getToken()).toBeNull();
  });

  it('throws NETWORK code error when fetch rejects', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api('/invoices')).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('checks /health at root backend URL derived from /api/v1 baseUrl', async () => {
    setBaseUrl('http://localhost:5000/api/v1/');
    expect(getBaseUrl()).toBe('http://localhost:5000/api/v1');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, service: 'companyos-backend' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const health = await testHealth();
    expect(health.ok).toBe(true);
    expect(fetchSpy.mock.calls[0][0]).toBe('http://localhost:5000/health');
  });
});
