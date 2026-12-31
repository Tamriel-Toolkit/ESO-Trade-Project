import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SettingsMenu from '../components/ui/SettingsMenu';
import { ThemeProvider } from '../components/theme-provider';
import { SettingsProvider, useSettings } from '../context/SettingsContext';

function openSettings(syncStatus = { status: 'online', latestScan: '3 October' }) {
  return render(
    <MemoryRouter><ThemeProvider><SettingsProvider>
      <SettingsMenu syncStatus={syncStatus} onOpenDevModal={vi.fn()} />
    </SettingsProvider></ThemeProvider></MemoryRouter>,
  );
}

async function openPreferences(user) {
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  return screen.getByRole('dialog', { name: 'Settings' });
}

function PreferencesProbe() {
  const settings = useSettings();
  return <>
    <output aria-label="Preferences">{[settings.autoRefreshInterval, settings.defaultMinDealScore, settings.itemsPerPage, settings.layoutMode].join('/')}</output>
    <button onClick={() => settings.setItemsPerPage('50')}>Set page size</button>
    <button onClick={() => settings.setAutoRefreshInterval('-1')}>Invalid refresh</button>
  </>;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllEnvs());

describe('settings dialog', () => {
  it('opens from the header, traps focus, and returns focus and scrolling on Escape', async () => {
    const user = userEvent.setup();
    openSettings();
    const dialog = await openPreferences(user);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');
    const close = within(dialog).getByRole('button', { name: 'Close settings' });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: 'Developer accounts' })).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('applies every setting and keeps it after a reload', async () => {
    const user = userEvent.setup();
    const choices = [['Server', 'EU'], ['Platform', 'PlayStation'], ['Row height', 'compact'], ['Results per page', '50'], ['Refresh results', '15'], ['Count as a deal', '1.25']];
    const view = openSettings();
    await openPreferences(user);
    for (const [name, value] of choices) await user.selectOptions(screen.getByRole('combobox', { name }), value);
    expect(screen.getByRole('option', { name: '20% below typical or better' }).selected).toBe(true);
    view.unmount();
    openSettings();
    await openPreferences(user);
    for (const [name, value] of choices) expect(screen.getByRole('combobox', { name })).toHaveValue(value);
  });

  it.each([['online', 'Newest listing: 3 October'], ['offline', 'Can’t reach the server.'], ['checking', 'Checking the server…']])('shows the %s server state', async (status, text) => {
    openSettings({ status, latestScan: '3 October' });
    await openPreferences(userEvent.setup());
    expect(screen.getByText(text)).toBeVisible();
  });

  it('exposes no developer account shortcut in production', async () => {
    vi.stubEnv('PROD', true);
    openSettings();
    await openPreferences(userEvent.setup());
    expect(screen.queryByText(/Developer/)).not.toBeInTheDocument();
  });
});

describe('preference validation', () => {
  it.each(['light', 'system', 'invalid'])('falls back to the supported dark palette for a stored %s theme', (theme) => {
    localStorage.setItem('eso-trade-theme', theme);
    // Each render exercises initialization rather than only checking a CSS class.
    openSettings();
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement).not.toHaveClass('light', 'system');
    expect(localStorage.getItem('eso-trade-theme')).toBe('dark');
  });

  it('rejects corrupt stored values and unsafe updates, keeping existing marketplace defaults', async () => {
    for (const key of ['auto-refresh', 'min-deal-score', 'items-per-page', 'layout-mode']) {
      localStorage.setItem('eso-setting-' + key, '-1');
    }
    const user = userEvent.setup();
    render(<SettingsProvider><PreferencesProbe /></SettingsProvider>);
    expect(screen.getByLabelText('Preferences')).toHaveTextContent('off/1.2/20/grid');
    await user.click(screen.getByRole('button', { name: 'Invalid refresh' }));
    expect(screen.getByLabelText('Preferences')).toHaveTextContent('off/1.2/20/grid');
  });

  it('works in memory when browser storage cannot be read or written', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('disabled'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled'); });
    const user = userEvent.setup();
    render(<SettingsProvider><PreferencesProbe /></SettingsProvider>);
    await user.click(screen.getByRole('button', { name: 'Set page size' }));
    expect(screen.getByLabelText('Preferences')).toHaveTextContent('off/1.2/50/grid');
  });
});
