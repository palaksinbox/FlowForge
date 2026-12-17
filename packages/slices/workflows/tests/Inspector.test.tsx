// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Inspector } from '../src/web/editor/Inspector';
import type { CanvasNode } from '../src/web/editor/graph-mapping';

afterEach(cleanup);

const node = (config: Record<string, unknown>): CanvasNode => ({ id: 'http1', type: 'flow', position: { x: 0, y: 0 }, data: { type: 'http', config } });
const trigger: CanvasNode = { id: 'manual1', type: 'flow', position: { x: 0, y: 0 }, data: { type: 'manual', config: {} } };

describe('Inspector', () => {
  it('validates with the server schema and marks the field', () => {
    render(<Inspector node={node({ url: '' })} upstream={[trigger]} onChange={() => {}} onDelete={() => {}} />);
    const url = screen.getByLabelText('URL');
    expect(screen.getByText('URL is required')).toBeTruthy();
    expect(url.getAttribute('aria-invalid')).toBe('true');
    expect(url.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('sends config changes up and offers template hints', () => {
    const onChange = vi.fn();
    render(<Inspector node={node({ url: 'https://x.io' })} upstream={[trigger]} onChange={onChange} onDelete={() => {}} />);
    fireEvent.change(screen.getByLabelText('Method'), { target: { value: 'POST' } });
    expect(onChange).toHaveBeenCalledWith({ config: expect.objectContaining({ method: 'POST', url: 'https://x.io' }) });
    expect(screen.getByText('{{http1.status}}')).toBeTruthy();
    expect(screen.getByText('{{trigger.<field>}}')).toBeTruthy();
  });

  it('warns that headers and body are stored in plain text (until encrypted credentials exist)', () => {
    render(<Inspector node={node({ url: 'https://x.io' })} upstream={[]} onChange={() => {}} onDelete={() => {}} />);
    const headers = screen.getByLabelText('Headers (JSON object)');
    const described = (headers.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    expect(described).toMatch(/plain text/i);
    expect(described).toMatch(/dummy/i);
    expect(screen.getAllByText(/plain text/i)).toHaveLength(2); // headers and body
  });

  it('renders extras supplied by the app (the webhook panel slot)', () => {
    render(<Inspector node={node({ url: 'https://x.io' })} upstream={[]} onChange={() => {}} onDelete={() => {}} extras={<p>extra panel</p>} />);
    expect(screen.getByText('extra panel')).toBeTruthy();
  });
});
