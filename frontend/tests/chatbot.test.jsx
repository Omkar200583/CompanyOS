import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Chatbot frontend contract: SSE streaming transport, JSON fallback,
 * honest degradation when the backend exposes no AI chat route, and the
 * floating widget UI (open, history, timestamps, typing, clear).
 */

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function sseResponse(chunks) {
  const body = chunks.join('\n\n');
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('chatbot service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('sendStream assembles SSE deltas into a reply', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      sseResponse([
        'data: {"conversationId":"c1","delta":"GST filing "}',
        'data: {"delta":"takes 48 hours."}',
        'data: [DONE]',
      ]),
    );
    const { chatbotApi } = await import('../src/services/chatbot.service.js');
    const deltas = [];
    const r = await chatbotApi.sendStream({ message: 'How long for GST?', onDelta: (d) => deltas.push(d) });
    expect(r.reply).toBe('GST filing takes 48 hours.');
    expect(r.conversationId).toBe('c1');
    expect(deltas).toEqual(['GST filing ', 'takes 48 hours.']);
  });

  it('sendStream rejects with ENDPOINT_UNAVAILABLE on 404 so callers can degrade', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ error: 'no route' }, 404));
    const { chatbotApi } = await import('../src/services/chatbot.service.js');
    await expect(chatbotApi.sendStream({ message: 'hi' })).rejects.toMatchObject({
      code: 'ENDPOINT_UNAVAILABLE',
    });
  });

  it('send posts message + context to /ai/chat', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ ok: true, reply: 'You have 2 open requests.', conversationId: 'c9' }),
    );
    const { chatbotApi, roleContext } = await import('../src/services/chatbot.service.js');
    const r = await chatbotApi.send({
      message: 'What are my requests?',
      context: roleContext({ role: 'CLIENT_ADMIN', name: 'Rohit', companyId: 'c1' }),
    });
    expect(r.reply).toContain('2 open requests');
    const [url, opts] = spy.mock.calls[0];
    expect(String(url)).toContain('/ai/chat');
    const body = JSON.parse(opts.body);
    expect(body.message).toBe('What are my requests?');
    expect(body.context.role).toBe('CLIENT_ADMIN');
  });
});

describe('ChatbotWidget UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders the floating button, opens the panel, sends a message and shows the streamed reply', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/ai/chat/stream')) {
        return sseResponse(['data: {"delta":"You have 3 open requests."}', 'data: [DONE]']);
      }
      return jsonResponse({ ok: true, reply: 'fallback' });
    });

    const { default: ChatbotWidget } = await import('../src/components/chatbot/ChatbotWidget.jsx');
    render(
      <MemoryRouter>
        <ChatbotWidget user={{ id: 'u1', name: 'Rohit Sharma', role: 'CLIENT_ADMIN' }} fallbackAnswer={() => 'local answer'} />
      </MemoryRouter>,
    );

    // Closed initially: only the FAB is visible.
    expect(screen.queryByLabelText('CompanyOS AI assistant')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Open the CompanyOS assistant/i }));
    const panel = await screen.findByLabelText('CompanyOS AI assistant');
    expect(panel).toBeInTheDocument();

    const input = screen.getByLabelText('Ask the CompanyOS assistant');
    fireEvent.change(input, { target: { value: 'What are my requests?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    await waitFor(() => {
      expect(screen.getByText(/3 open requests/)).toBeInTheDocument();
    });
  });

  it('falls back to the local engine and labels it when the backend has no AI route', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse({ error: 'no route' }, 404));

    const { default: ChatbotWidget } = await import('../src/components/chatbot/ChatbotWidget.jsx');
    render(
      <MemoryRouter>
        <ChatbotWidget user={{ id: 'u1', name: 'Asha', role: 'admin' }} fallbackAnswer={() => 'Computed from your workspace data: 2 pending approvals.'} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Open the CompanyOS assistant/i }));
    const input = await screen.findByLabelText('Ask the CompanyOS assistant');
    fireEvent.change(input, { target: { value: 'approvals?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    await waitFor(() => {
      expect(screen.getByText(/Computed from your workspace data/)).toBeInTheDocument();
    });
  });
});
