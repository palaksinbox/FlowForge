// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunView } from '../src/contract';
import { RunPanel } from '../src/web';
import { approvalGraph } from './fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function waitingRun(): RunView {
  return {
    id: 'r1',
    workflowId: 'w1',
    workflowName: 'W',
    graph: approvalGraph(),
    trigger: { name: 'Ada' },
    source: 'manual',
    status: 'waiting',
    nodes: {
      m: { status: 'succeeded', attempts: 1, output: {}, ms: 3 },
      ap: { status: 'waiting', attempts: 1, output: { message: 'Ship 2.4.1?' } },
    },
    createdAt: new Date().toISOString(),
    startedAt: new Date().toISOString(),
  };
}

describe('RunPanel', () => {
  it('shows the approval card; Approve posts the decision; without EventSource it falls back to polling', async () => {
    let run = waitingRun();
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/workflows/w1/runs?limit=30') return json([{ id: 'r1', status: run.status, source: 'manual', createdAt: run.createdAt }]);
      if (url === '/api/runs/r1') return json(run);
      if (url === '/api/runs/r1/nodes/ap/decision' && init?.method === 'POST') {
        run = { ...run, status: 'succeeded', finishedAt: new Date().toISOString(), nodes: { ...run.nodes, ap: { status: 'succeeded', attempts: 1, output: { approved: true } }, t: { status: 'succeeded', attempts: 1, output: { text: 'done' } } } };
        return json({ ok: true }, 202);
      }
      return json({ error: 'unexpected ' + url }, 500);
    });
    vi.stubGlobal('fetch', fetch);

    render(
      <QueryClientProvider client={new QueryClient()}>
        <RunPanel workflowId="w1" runId="r1" onSelectRun={() => {}} focusedNodeId={null} onFocusNode={() => {}} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('Ship 2.4.1?')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/runs/r1/nodes/ap/decision', expect.objectContaining({ body: JSON.stringify({ approved: true }) })));
    await waitFor(() => expect(screen.queryByText('Waiting for your decision')).toBeNull(), { timeout: 4000 });
    expect(screen.getAllByText('Succeeded').length).toBeGreaterThan(0);
  });

  it('asks to save first when the workflow is new', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RunPanel workflowId={null} runId={null} onSelectRun={() => {}} focusedNodeId={null} onFocusNode={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.getByText('No runs yet')).toBeTruthy();
  });
});
