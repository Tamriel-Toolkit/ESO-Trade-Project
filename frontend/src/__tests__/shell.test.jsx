import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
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
  api: { fetchSystemStatus: vi.fn(), fetchDevUsers: vi.fn(), devUpdateUser: vi.fn(), devDeleteUser: vi.fn(), registerUser: vi.fn(), clearAllListings: vi.fn(), fetchSearchSuggestions: vi.fn(() => Promise.resolve({ success: true, sets: [], items: [] })) },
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
  it('links straight to each section', () => {
    renderShell(<Navbar />);
    expect(screen.getByRole('link', { name: 'ESO Marketplace home' })).toHaveAttribute('href', '/');
    const links = within(screen.getByRole('navigation', { name: 'Main navigation' })).getAllByRole('link');
    expect(links.map(link => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Prices', '/marketplace'], ['Builds', '/builds'], ['Characters', '/characters'], ['Share listings', '/contribute']]);
    expect(links.some(link => link.hasAttribute('aria-current'))).toBe(false);
  });

  it.each([['/builds/12', 'Builds'], ['/traits', 'Characters'], ['/characters/4', 'Characters'], ['/marketplace', 'Prices']])('marks the section for %s', (path, name) => {
    renderShell(<Navbar />, path);
    expect(screen.getByRole('link', { current: 'page' })).toHaveAccessibleName(name);
  });
});

describe('utility control parity', () => {
  it('asks for the server status only when Settings opens', async () => {
    doubles.api.fetchSystemStatus.mockClear();
    doubles.api.fetchSystemStatus.mockResolvedValue({ success: true, latest_scan_at: null });
    render(<MemoryRouter><SettingsProvider><Navbar /></SettingsProvider></MemoryRouter>);
    expect(doubles.api.fetchSystemStatus).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(doubles.api.fetchSystemStatus).toHaveBeenCalledOnce();
    expect(await screen.findByText('Newest listing: No listings yet')).toBeVisible();
  });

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
    await user.click(screen.getByRole('link', { name: 'Create account' }));
    expect(screen.getByLabelText('Current destination')).toHaveTextContent('/login:register');
    expect(screen.queryByRole('link', { name: 'Create account' })).not.toBeInTheDocument();
    view.unmount();
    // Existing local development account identity; no API or session write is made.
    doubles.auth.user = { id: 1, username: 'Blake' };
    renderShell(<UserMenu />);
    const trigger = screen.getByRole('button', { name: 'Account menu' });
    await user.click(trigger);
    expect(screen.getByRole('link', { name: 'Characters' })).toHaveAttribute('href', '/characters');
    expect(screen.getByRole('link', { name: 'My orders' })).toHaveAttribute('href', '/my-orders');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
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
    await user.click(screen.getByRole('button', { name: 'New test account' }));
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

  it('offers a search and links when a page doesn’t exist', async () => {
    renderShell(<NotFound />, '/nowhere');
    expect(screen.getByRole('link', { name: 'prices' })).toHaveAttribute('href', '/marketplace');
    expect(screen.getByRole('link', { name: 'builds' })).toHaveAttribute('href', '/builds');
    await userEvent.type(screen.getByRole('combobox', { name: 'Item or set name' }), 'Deadly{Enter}');
    expect(screen.getByLabelText('Current destination')).toHaveTextContent('/marketplace');
  });
});
