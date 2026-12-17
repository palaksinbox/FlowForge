// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInScreen } from '../src/web';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderScreen = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SignInScreen />
    </QueryClientProvider>,
  );

describe('SignInScreen', () => {
  it('shows field errors without calling the server', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderScreen();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nope' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Must be a valid email address.')).toBeTruthy();
    expect(screen.getByText('Must be at least 8 characters.')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the server's message and sends the CSRF header", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Email or password is wrong.' }), { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    renderScreen();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@x.io' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Email or password is wrong.'));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/auth/login');
    expect(init.headers['x-flowforge']).toBe('1');
    expect(init.credentials).toBe('same-origin');
  });
});
