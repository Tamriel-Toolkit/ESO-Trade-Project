import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Navbar from '../components/ui/navbar';
import SettingsMenu from '../components/ui/SettingsMenu';
import UserMenu from '../components/ui/UserMenu';
import DevAccountModal from '../components/dev/DevAccountModal';
import NotFound from '../pages/NotFound';
import { SettingsProvider } from '../context/SettingsContext';

const doubles = vi.hoisted(() => ({
  auth: { user: null, logout: vi.fn(), devBypass: vi.fn(), refreshUser: vi.fn() },
  theme: { platform: 'PC', serverLocation: 'NA', theme: 'dark', togglePlatform: vi.fn(), toggleServerLocation: vi.fn(), setTheme: vi.fn() },
  api: { fetchSystemStatus: vi.fn(), fetchDevUsers: vi.fn(), devUpdateUser: vi.fn(), devDeleteUser: vi.fn(), registerUser: vi.fn(), clearAllListings: vi.fn() },
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => doubles.auth }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => doubles.theme }));
vi.mock('../api/api', () => doubles.api);

function LocationReadout() {
  const location = useLocation();
  return <output aria-label="Current destination">{location.pathname}{location.state?.defaultTab ? `:${location.state.defaultTab}` : ''}</output>;
}
function renderShell(content, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{content}<button>Outside control</button><LocationReadout /></MemoryRouter>);
}

beforeEach(() => {
  doubles.auth.user = null;
  Object.assign(doubles.theme, { platform: 'PC', serverLocation: 'NA', theme: 'dark' });
  doubles.api.fetchSystemStatus.mockResolvedValue({ success: false });
  doubles.api.fetchDevUsers.mockResolvedValue({ users: [] });
  doubles.auth.logout.mockResolvedValue({ success: true });
});

describe('navigation and product identity', () => {
  it('opens tools with the keyboard and returns focus on Escape', async () => {
    const user = userEvent.setup();
    renderShell(<Navbar />);
    expect(screen.getByRole('link', { name: 'ESO Marketplace home' })).toHaveAttribute('href', '/');
    const tools = screen.getByRole('button', { name: 'Tools' });
    act(() => tools.focus());
    await user.keyboard('{Enter}');
    expect(tools).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('link', { name: 'Requests' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(tools).toHaveFocus();
    expect(tools).toHaveAttribute('aria-expanded', 'false');
  });

  it('retains direct tool routes, contribution help and the current page', async () => {
    const user = userEvent.setup();
    renderShell(<Navbar />, '/builds');
    await user.click(screen.getByRole('button', { name: 'Tools' }));
    expect(screen.getByRole('link', { name: 'Builds' })).toHaveAttribute('aria-current', 'page');
    const link = screen.getByRole('link', { name: 'Trait research' });
    expect(link).toHaveAttribute('href', '/traits');
    await user.click(link);
    expect(screen.getByLabelText('Current destination')).toHaveTextContent('/traits');
    expect(screen.getByRole('button', { name: 'Tools' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('link', { name: 'Share listings' })).toHaveAttribute('href', '/contribute');
  });
});

describe('utility control parity', () => {
  it('opens developer accounts after closing settings', async () => {
    const user = userEvent.setup();
    const openDeveloper = vi.fn();
    render(<MemoryRouter><SettingsProvider><SettingsMenu syncStatus={{ status: 'checking' }} onOpenDevModal={openDeveloper} /></SettingsProvider></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Developer accounts' }));
    await waitFor(() => expect(openDeveloper).toHaveBeenCalledOnce());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
  });

  it('preserves guest registration destination/state and authenticated sign-out', async () => {
    const user = userEvent.setup();
    const view = renderShell(<UserMenu />, '/traits');
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(screen.getByRole('link', { name: 'Create Account' }));
    expect(screen.getByLabelText('Current destination')).toHaveTextContent('/login:register');
    expect(screen.queryByRole('link', { name: 'Create Account' })).not.toBeInTheDocument();
    view.unmount();
    // Existing local development account identity; no API or session write is made.
    doubles.auth.user = { id: 1, username: 'Blake' };
    renderShell(<UserMenu />);
    const trigger = screen.getByRole('button', { name: 'Account menu' });
    await user.click(trigger);
    expect(screen.getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/characters');
    expect(screen.getByRole('link', { name: 'My orders' })).toHaveAttribute('href', '/my-orders');
    await user.click(screen.getByRole('button', { name: 'Sign Out' }));
    expect(doubles.auth.logout).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('developer and fallback presentation', () => {
  it('does not load a closed developer dialog and gives create inputs persistent visible labels', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<DevAccountModal isOpen={false} onClose={onClose} />);
    expect(doubles.api.fetchDevUsers).not.toHaveBeenCalled();
    rerender(<DevAccountModal isOpen onClose={onClose} />);
    await screen.findByText('No accounts found.');
    await user.click(screen.getByRole('button', { name: 'Create Test Account' }));
    for (const name of ['Username', 'Email', 'Password', 'ESO handle']) expect(screen.getByLabelText(name)).toBeVisible();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(doubles.api.registerUser).not.toHaveBeenCalled();
    expect(doubles.api.clearAllListings).not.toHaveBeenCalled();
  });

  it('provides distinct account action names and labels every existing edit field', async () => {
    doubles.api.fetchDevUsers.mockResolvedValue({ users: [{ id: 1, username: 'Blake', email: 'blake@esotrade.local', eso_handle: '@Blake', role: 'admin' }] });
    const user = userEvent.setup();
    render(<DevAccountModal isOpen onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Edit account @Blake' }));
    expect(screen.getByLabelText('Username')).toHaveValue('Blake');
    expect(screen.getByLabelText('Email')).toHaveValue('blake@esotrade.local');
    expect(screen.getByLabelText('ESO handle')).toHaveValue('@Blake');
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(screen.getByRole('button', { name: 'Delete account @Blake' })).toBeVisible();
    expect(doubles.api.devUpdateUser).not.toHaveBeenCalled();
    expect(doubles.api.devDeleteUser).not.toHaveBeenCalled();
  });

  it('offers direct fallback links, not nested interactive controls', () => {
    renderShell(<NotFound />);
    const market = screen.getByRole('link', { name: 'Search listings' });
    expect(market).toHaveAttribute('href', '/marketplace');
    expect(market.querySelector('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'go to the home page' })).toHaveAttribute('href', '/');
  });
});
