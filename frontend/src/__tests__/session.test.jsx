import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import UploadKeys from '../components/settings/UploadKeys';
import UserMenu from '../components/ui/UserMenu';
import SignInFirst from '../components/SignInFirst';
import { AuthProvider, useAuth } from '../context/AuthContext';

const api = vi.hoisted(() => Object.fromEntries(['fetchCurrentUser', 'loginUser', 'registerUser', 'devBypassLogin', 'logoutUser',
  'fetchUploadKeys', 'createUploadKey', 'replaceUploadKey', 'removeUploadKey'].map(name => [name, vi.fn()])));
vi.mock('../api/api', () => api);

const USER = { id: 1, username: 'Tester', email: 'tester@example.test' };
const KEY = { id: 7, created_at: 1900000000, expires_at: 4000000000, last_used_at: null };
function Who() { const { user, loading, login } = useAuth(); return <><output>{loading ? 'checking' : user?.username || 'nobody'}</output><button onClick={() => login('a', 'b')}>In</button></>; }
const open = () => render(<MemoryRouter><AuthProvider><Who /><UserMenu /></AuthProvider></MemoryRouter>);

beforeEach(() => { Object.values(api).forEach(mock => mock.mockReset()); localStorage.clear(); });

describe('session', () => {
  it('drops the session older versions stored and keeps none itself', async () => {
    localStorage.setItem('eso_trade_token', 'old');
    api.fetchCurrentUser.mockResolvedValue({ success: false, status: 401 });
    api.loginUser.mockResolvedValue({ success: true, user: USER });
    open();
    expect(await screen.findByText('nobody')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'In' }));
    expect(screen.getByText('Tester')).toBeVisible();
    expect(Object.keys(localStorage)).toEqual(['eso-session-changed']);
  });

  it('follows a sign-out in another tab but not a dropped connection', async () => {
    api.fetchCurrentUser.mockResolvedValueOnce({ success: true, user: USER }).mockResolvedValueOnce({ success: false, error: 'offline' }).mockResolvedValue({ success: false, status: 401 });
    open();
    expect(await screen.findByText('Tester')).toBeVisible();
    await act(async () => { window.dispatchEvent(new Event('auth:unauthorized')); });
    expect(screen.getByText('Tester')).toBeVisible();
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'eso-session-changed' })); });
    expect(screen.getByText('nobody')).toBeVisible();
  });

  it('stays signed in and says so when signing out fails', async () => {
    api.fetchCurrentUser.mockResolvedValue({ success: true, user: USER });
    api.logoutUser.mockResolvedValueOnce({ success: false }).mockResolvedValue({ success: true });
    open();
    await screen.findByText('Tester');
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t sign out');
    expect(screen.getAllByText('Tester')[0]).toBeVisible();
    localStorage.setItem('eso-shopping', JSON.stringify({ [USER.id]: { last: {} }, other: { last: {} } }));
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByText('nobody')).toBeVisible();
    expect(JSON.parse(localStorage.getItem('eso-shopping'))).toEqual({ other: { last: {} } });
  });
});

describe('a check that fails', () => {
  const page = () => render(<MemoryRouter><AuthProvider><Who /><SignInFirst title="Sign in to see this">Because.</SignInFirst><UserMenu /></AuthProvider></MemoryRouter>);

  it('never tells people to sign in, and can be tried again', async () => {
    api.fetchCurrentUser.mockResolvedValueOnce({ success: false, status: 429 }).mockResolvedValueOnce({ success: false, error: 'offline' }).mockResolvedValue({ success: true, user: USER });
    page();
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t check if you’re signed in');
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.queryByText(/^Sign in/)).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(screen.queryByText(/^Sign in/)).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(screen.getAllByText('Tester')[0]).toBeVisible();
  });

  it('recovers by itself, asking less often each time', async () => {
    vi.useFakeTimers();
    try {
      api.fetchCurrentUser.mockResolvedValue({ success: false, status: 429 });
      page();
      await act(async () => {});
      for (const [seconds, calls] of [[4, 1], [1, 2], [14, 2], [1, 3]]) {
        await act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
        expect(api.fetchCurrentUser).toHaveBeenCalledTimes(calls);
      }
      api.fetchCurrentUser.mockResolvedValue({ success: true, user: USER });
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(screen.getByText('Tester')).toBeVisible();
      const calls = api.fetchCurrentUser.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(300000));
      expect(api.fetchCurrentUser).toHaveBeenCalledTimes(calls);
    } finally { vi.useRealTimers(); }
  });

  it.each([401, 404])('still asks visitors without an account to sign in (%s)', async status => {
    api.fetchCurrentUser.mockResolvedValue({ success: false, status });
    page();
    expect(await screen.findByRole('heading', { name: 'Sign in to see this' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('upload keys', () => {
  it('shows a new key once and asks before replacing or removing one', async () => {
    api.fetchUploadKeys.mockResolvedValueOnce({ success: true, keys: [] }).mockResolvedValue({ success: true, keys: [KEY] });
    api.createUploadKey.mockResolvedValue({ success: true, secret: 'upload_first' });
    api.replaceUploadKey.mockResolvedValue({ success: true, secret: 'upload_second' });
    api.removeUploadKey.mockResolvedValue({ success: false, error: 'Upload key not found.' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(<UploadKeys />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'New key' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'New key' }));
    expect(screen.getByRole('textbox')).toHaveValue('upload_first');
    expect(screen.getByText(/not used yet/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Replace/ }));
    expect(api.replaceUploadKey).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /^Replace/ }));
    expect(api.replaceUploadKey).toHaveBeenCalledExactlyOnceWith(7);
    expect(screen.getByRole('textbox')).toHaveValue('upload_second');
    await userEvent.click(screen.getByRole('button', { name: /^Remove/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Upload key not found.');
    confirm.mockRestore();
  });

  it('says when keys can’t be loaded', async () => {
    api.fetchUploadKeys.mockResolvedValue({ success: false, error: 'Check your connection and try again.' });
    render(<UploadKeys />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection');
    expect(screen.getByRole('button', { name: 'New key' })).toBeDisabled();
  });
});
