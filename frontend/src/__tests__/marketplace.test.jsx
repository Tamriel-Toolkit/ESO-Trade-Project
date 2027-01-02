import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import Marketplace from '../pages/Marketplace';
import SavedSearchesCard from '../components/SavedSearchesCard';
import * as api from '../api/api';
import { saveLastShopping, saveMarkedSlots } from '../lib/shoppingMemory';
import { SettingsProvider, useSettings } from '../context/SettingsContext';

vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Test navigation" /> }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../components/theme-provider', () => ({
  useTheme: () => {
    const [serverLocation, setServerLocation] = React.useState(() => localStorage.getItem('eso-server-location') || 'NA');
    const [platform, setPlatform] = React.useState('PC');
    return { serverLocation, platform, setServerLocation, setPlatform };
  },
}));
// Keep the removed catalog helper as a mock-only tripwire: this page must never call it.
vi.mock('../api/api', () => ({ fetchSearchSuggestions: vi.fn().mockResolvedValue({ success: true, sets: [], items: [] }), fetchTaxonomy: vi.fn(), fetchMarketListings: vi.fn(), fetchCatalogItems: vi.fn(), clearAllListings: vi.fn(), fetchSavedSearches: vi.fn(), createSavedSearch: vi.fn(), setSavedSearchPinned: vi.fn(), deleteSavedSearch: vi.fn(), fetchBuildDeals: vi.fn() }));

// Existing native observation read from the isolated SQLite copy on 7 September 2026.
// No fabricated listings are inserted into the application or a database.
const ring = { listing_id: 10000950, game_item_id: 219321, item_name: 'Coup De Grâce Ring', item_category: 'Jewelry', item_subcategory: 'Ring', item_icon: 'gear_breton_ring_a.png', price: 1999, quantity: 1, active_stacks: 1, quality: 4, seller_name: '@Danielzzz', guild_name: 'Lost Ark', location: 'Gonfalon Bay, High Isle', discovered_at: '2026-09-03 01:30:58', observed_min_price: 1999, observed_max_price: 15000, observed_avg_price: 8500, value_index: 4.252126063031516 };
function CurrentLocation() {
  const location = useLocation();
  return <output aria-label="Current location" data-route-state={JSON.stringify(location.state)}>{location.pathname}{location.search}{location.hash}</output>;
}
const openMarket = (path = '/marketplace', controls = null) => render(<MemoryRouter initialEntries={[path]}><SettingsProvider>{controls}<Marketplace /><CurrentLocation /></SettingsProvider></MemoryRouter>);

function HistoryControls() {
  const navigate = useNavigate();
  return <><button onClick={() => navigate(-1)}>Back</button><button onClick={() => navigate(1)}>Forward</button><button onClick={() => navigate('/marketplace?server=NA')}>Bare search</button></>;
}
const currentParams = () => new URL(screen.getByLabelText('Current location').textContent, 'https://example.test').searchParams;

describe('pieces a character needs', () => {
  const needed = listing => ({ success: true, deals_by_slot: [{ slot_id: 9, listings: [{ id: ring.listing_id, trait_matches: true, ...listing }] }] });
  afterEach(() => { auth.user = null; localStorage.clear(); });
  const shop = () => { auth.user = { id: 5 }; saveLastShopping(5, { build: { id: 3, title: 'Tank' }, character: { id: 7, name: 'First Hero' } }); };
  const loaded = () => screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });

  it('marks a listing with a piece that is still to buy, and links to the shopping list', async () => {
    shop();
    api.fetchBuildDeals.mockResolvedValue(needed());
    openMarket();
    await loaded();
    expect(await screen.findByRole('link', { name: 'First Hero needs this' })).toHaveAttribute('href', '/builds/3?character=7');
    expect(api.fetchBuildDeals).toHaveBeenCalledWith(3, { server: 'NA', characterId: 7 });
  });

  it('marks nothing that is bought, was sold, has the wrong trait, or belongs to someone signed out', async () => {
    shop();
    api.fetchBuildDeals.mockResolvedValue(needed({ trait_matches: false }));
    const wrongTrait = openMarket();
    await loaded();
    expect(screen.queryByText(/needs this/)).toBeNull();
    wrongTrait.unmount();
    api.fetchBuildDeals.mockResolvedValue(needed());
    saveMarkedSlots('bought', 5, 3, 7, new Set([9]));
    const bought = openMarket();
    await loaded();
    expect(screen.queryByText(/needs this/)).toBeNull();
    bought.unmount();
    saveMarkedSlots('bought', 5, 3, 7, new Set());
    saveMarkedSlots('gone', 5, 3, 7, new Set([ring.listing_id]));
    const sold = openMarket();
    await loaded();
    expect(screen.queryByText(/needs this/)).toBeNull();
    sold.unmount();
    api.fetchBuildDeals.mockClear();
    auth.user = null;
    openMarket();
    await loaded();
    expect(api.fetchBuildDeals).not.toHaveBeenCalled();
  });
});

describe('bookmark and history synchronization', () => {
  it('restores every filter, removes absent parameters, and resets page offsets before fetching', async () => {
    const user = userEvent.setup();
    const url = '/marketplace?server=NA&search=ring&set=Deadly+Strike&category=Jewelry&subcategory=Ring&slot=ring&trait=Infused&rarity=4&location=Summerset&guild=Lost+Ark&max_age=7&sort=price_asc&deals=1&min_value_index=1.75';
    openMarket(url, <HistoryControls />);
    await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    const original = { limit: 20, offset: 0, platform: 'PC', server: 'NA', search: 'ring', set: 'Deadly Strike', category: 'Jewelry', subcategory: 'Ring', slot: 'ring', trait: 'Infused', rarity: '4', location: 'Summerset', guild: 'Lost Ark', max_age: '7', sort: 'price_asc', min_value_index: 1.75 };
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(original);
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('combobox', { name: 'Last seen' })).toHaveValue('7');
    expect(screen.getByRole('checkbox', { name: 'Deals only (43% below typical or better)' })).toBeChecked();
    await user.click(screen.getByLabelText('Go to next page'));
    api.fetchMarketListings.mockClear();
    await user.click(screen.getByRole('button', { name: 'Bare search' }));
    expect(api.fetchMarketListings).toHaveBeenCalledExactlyOnceWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', sort: 'newest' });
    expect(screen.getByRole('combobox', { name: 'Quality' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Last seen' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Item or set name' })).toHaveValue('');
    expect(screen.queryByRole('button', { name: /^Set.*remove filter$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ ...original, offset: 20 });
    expect(screen.getByRole('combobox', { name: 'Quality' })).toHaveValue('4');
    await user.click(screen.getByRole('button', { name: 'Forward', exact: true }));
    expect(api.fetchMarketListings.mock.lastCall[0]).not.toHaveProperty('set');
  });

  it('groups typing into one history entry and preserves spaces; discrete changes and reset are navigable', async () => {
    const user = userEvent.setup();
    openMarket('/marketplace', <HistoryControls />);
    await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    await user.type(screen.getByRole('combobox', { name: 'Item or set name' }), 'deadly ring{Enter}');
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(currentParams().get('search')).toBe('deadly ring');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Quality' }), '4');
    expect(currentParams().get('rarity')).toBe('4');
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(screen.getByRole('combobox', { name: 'Item or set name' })).toHaveValue('deadly ring');
    expect(currentParams().has('rarity')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(screen.getByRole('combobox', { name: 'Item or set name' })).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Forward', exact: true }));
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(currentParams().toString()).toBe('server=NA&platform=PC');
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(screen.getByRole('combobox', { name: 'Item or set name' })).toHaveValue('deadly ring');
  });

  it('removes exact equipment chips and saves/restores the effective deal threshold independently of preferences', async () => {
    const user = userEvent.setup();
    auth.user = { id: 1 };
    localStorage.setItem('eso-setting-min-deal-score', '1.0');
    const stored = { server: 'NA', set: 'Staff Set', weapon: 'ice-staff', deals_only: true, min_value_index: '1.75' };
    api.fetchSavedSearches.mockResolvedValue({ success: true, saved_searches: [{ id: 1, name: 'Ice staff deals', filter_params: stored }] });
    api.createSavedSearch.mockImplementation(async (name, filter_params) => ({ success: true, saved_search: { id: 2, name, filter_params } }));
    openMarket('/marketplace', <HistoryControls />);
    await user.click(screen.getByRole('button', { name: 'Saved searches' }));
    await user.click(await screen.findByRole('button', { name: 'Apply Ice staff deals' }));
    expect(currentParams().get('min_value_index')).toBe('1.75');
    expect(currentParams().get('weapon')).toBe('ice-staff');
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ server: 'NA', set: 'Staff Set', weapon: 'ice-staff', min_value_index: 1.75 }));
    await user.click(screen.getByRole('button', { name: 'Save this search' }));
    await user.clear(screen.getByRole('textbox', { name: 'Search name' }));
    await user.type(screen.getByRole('textbox', { name: 'Search name' }), 'Copy');
    await user.click(screen.getByRole('button', { name: 'Save search' }));
    expect(api.createSavedSearch).toHaveBeenCalledWith('Copy', expect.objectContaining(stored));
    await user.click(screen.getByRole('button', { name: 'Close saved searches' }));
    await user.click(screen.getByRole('button', { name: /^Weapon: .*remove filter$/ }));
    expect(currentParams().has('weapon')).toBe(false);
    expect(api.fetchMarketListings.mock.lastCall[0]).not.toHaveProperty('weapon');
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(currentParams().get('weapon')).toBe('ice-staff');
  });

  it('normalizes malformed links without loops or hidden invalid control values', async () => {
    openMarket('/marketplace?server=bad&trait=invalid&rarity=99&max_age=nope&sort=bad&slot=999&deals=1&min_value_index=-1');
    await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(currentParams().toString()).toBe('server=NA&platform=PC&deals=1&min_value_index=1.2');
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('combobox', { name: 'Trait' })).toHaveValue('');
  });

  it('changes the linked server without discarding other criteria and restores it on Back', async () => {
    const user = userEvent.setup();
    openMarket('/marketplace?server=EU&set=Deadly+Strike&slot=ring&trait=Bloodthirsty', <HistoryControls />);
    expect(screen.getByRole('heading', { name: /No PC\/Mac Europe listings yet/ })).toBeVisible();
    expect(api.fetchMarketListings).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Show North America' }));
    expect(Object.fromEntries(currentParams())).toMatchObject({ server: 'NA', set: 'Deadly Strike', slot: 'ring', trait: 'Bloodthirsty' });
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ server: 'NA', set: 'Deadly Strike', slot: 'ring', trait: 'Bloodthirsty' }));
    await user.click(screen.getByRole('button', { name: 'Back', exact: true }));
    expect(screen.getByRole('combobox', { name: 'Server' })).toHaveValue('PC-EU');
  });
});

function PreferenceControls() {
  const settings = useSettings();
  return <>
    <button onClick={() => settings.setItemsPerPage('50')}>Use 50 results</button>
    <button onClick={() => settings.setItemsPerPage('100')}>Use 100 results</button>
    <button onClick={() => settings.setDefaultMinDealScore('1.5')}>Use 1.5 score</button>
    <button onClick={() => settings.setDefaultMinDealScore('1.0')}>Use 1.0 score</button>
    <button onClick={() => settings.setLayoutMode('compact')}>Use compact layout</button>
    <button onClick={() => settings.setAutoRefreshInterval('off')}>Disable refresh</button>
  </>;
}

beforeEach(() => {
  localStorage.clear();
  auth.user = null;
  api.fetchTaxonomy.mockResolvedValue({ Jewelry: ['Ring'], Materials: ['Style Material'] });
  api.fetchMarketListings.mockResolvedValue({ listings: [ring], total: 278 });
  api.fetchCatalogItems.mockResolvedValue({ items: [], total: 0 });
  api.fetchSavedSearches.mockResolvedValue({ success: true, saved_searches: [] });
});
afterEach(() => vi.useRealTimers());

describe('marketplace preference behavior', () => {
  it('applies persisted preferences and resets offsets on live page-size and threshold changes', async () => {
    localStorage.setItem('eso-setting-items-per-page', '50');
    localStorage.setItem('eso-setting-min-deal-score', '1.25');
    localStorage.setItem('eso-setting-layout-mode', 'compact');
    const user = userEvent.setup();
    openMarket('/marketplace', <PreferenceControls />);
    const card = await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(card.closest('table')).toHaveClass('is-compact');
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 50, offset: 0 }));
    await user.click(screen.getByLabelText('Go to next page'));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 50 })));
    await user.click(screen.getByRole('button', { name: 'Use 100 results' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 100, offset: 0 })));
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Deals only (20% below typical or better)' }));
    await user.click(screen.getByLabelText('Go to next page'));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100, min_value_index: 1.25 })));
    await user.click(screen.getByRole('button', { name: 'Use 1.5 score' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 100, offset: 0, min_value_index: 1.5 })));
    expect(screen.getByRole('checkbox', { name: 'Deals only (33% below typical or better)' })).toBeChecked();
    // The client must not truncate or re-filter results returned by the API.
    expect(screen.getByRole('button', { name: 'Details for Coup De Grâce Ring' })).toBeVisible();
  });

  it('opens the market chosen in Settings from the menu, and a link with filters as it was shared', async () => {
    localStorage.setItem('eso-server-location', 'EU');
    const { unmount } = openMarket('/marketplace');
    expect(await screen.findByRole('button', { name: 'Show North America' })).toBeVisible();
    expect(api.fetchMarketListings).not.toHaveBeenCalled();
    unmount();
    openMarket('/marketplace?search=Ring');
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ server: 'NA', search: 'Ring' })));
  });

  it('changes the layout immediately without an unnecessary API request', async () => {
    const user = userEvent.setup();
    openMarket('/marketplace', <PreferenceControls />);
    const card = await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(card.closest('table')).not.toHaveClass('is-compact');
    const count = api.fetchMarketListings.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Use compact layout' }));
    expect(card.closest('table')).toHaveClass('is-compact');
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(count);
  });

  it('serializes refreshes, preserves cards/focus on failure, retries, and stops when disabled', async () => {
    vi.useFakeTimers();
    localStorage.setItem('eso-setting-auto-refresh', '15');
    const view = openMarket('/marketplace', <PreferenceControls />);
    await act(async () => {});
    const card = screen.getByRole('button', { name: 'Details for Coup De Grâce Ring' });
    act(() => card.focus());
    let finishRefresh;
    api.fetchMarketListings.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve; }));
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(2);
    expect(card).toHaveFocus();
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(2);
    await act(async () => finishRefresh({ error: 'API unavailable', total: 0, listings: [] }));
    expect(card).toHaveFocus();
    expect(card).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('last results that loaded');
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Disable refresh' })));
    const count = api.fetchMarketListings.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(120000));
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(count);
    view.unmount();
  });

  it('ignores old-query responses and clears polling when unmounted', async () => {
    vi.useFakeTimers();
    localStorage.setItem('eso-setting-auto-refresh', '30');
    const view = openMarket();
    await act(async () => {});
    let finishOldQuery;
    api.fetchMarketListings.mockImplementationOnce(() => new Promise(resolve => { finishOldQuery = resolve; }));
    await act(() => vi.advanceTimersByTimeAsync(30000));
    api.fetchMarketListings.mockResolvedValue({ total: 0, listings: [] });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Materials' })));
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'Materials' }));
    await act(async () => finishOldQuery({ total: 278, listings: [ring] }));
    expect(screen.queryByRole('button', { name: 'Details for Coup De Grâce Ring' })).not.toBeInTheDocument();
    view.unmount();
    const count = api.fetchMarketListings.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(120000));
    expect(api.fetchMarketListings).toHaveBeenCalledTimes(count);
  });

  it('returns to a valid page if refreshed observations reduce the page count', async () => {
    vi.useFakeTimers();
    localStorage.setItem('eso-setting-auto-refresh', '60');
    openMarket();
    await act(async () => {});
    await act(async () => fireEvent.click(screen.getByLabelText('Go to next page')));
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 20 }));
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [ring] });
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
    expect(screen.getByRole('button', { name: 'Details for Coup De Grâce Ring' })).toBeVisible();
  });

  it('shows a retryable error instead of claiming an initial API failure is an empty market', async () => {
    api.fetchMarketListings.mockResolvedValueOnce({ total: 0, listings: [], error: 'Unavailable' });
    const user = userEvent.setup();
    openMarket();
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load listings');
    expect(screen.queryByText('No listings yet')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' })).toBeVisible();
  });
});

describe('marketplace presentation parity', () => {
  it('preserves the historical feathers example: three stacks, 300 items, and separate unit/stack prices', async () => {
    // Same observed record as docs/design/issue-132/fixtures.js; read from the isolated API copy.
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [{ listing_id: 10000762, game_item_id: 212134, item_name: 'Tide-Born Feathers', item_icon: 'styleitemicon_u46_solsticeargonians.png', item_category: 'Materials', item_subcategory: 'Style Material', price: 2100, quantity: 100, active_stacks: 3, quality: 1, guild_name: 'Lost Ark', seller_name: '@wangpm001', location: 'Gonfalon Bay, High Isle', discovered_at: '2026-09-03 01:32:23', observed_avg_price: 2100, value_index: 1 }] });
    openMarket('/marketplace', <PreferenceControls />);
    const offer = await screen.findByRole('button', { name: 'Details for Tide-Born Feathers' });
    const row = offer.closest('tr');
    expect(row).toHaveTextContent('100 × 3 stacks');
    expect(row).toHaveTextContent('2,100g');
    expect(row).toHaveTextContent('210,000g');
    expect(row).toHaveTextContent('Gonfalon Bay, High Isle');
  });
  it('opens trader details by keyboard, copies the item name and restores focus', async () => {
    const user = userEvent.setup();
    openMarket();
    const offer = await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    offer.focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Close listing' })).toHaveFocus();
    expect(within(dialog).getByText('Price').parentElement).toHaveTextContent('1,999g');
    expect(within(dialog).queryByText('Total')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Copy item name' }));
    expect(await navigator.clipboard.readText()).toBe('Coup De Grâce Ring');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Copied');
    await user.keyboard('{Escape}');
    expect(offer).toHaveFocus();
  });

  it('retains query filters, resets pagination on refinement, and uses the existing deal threshold', async () => {
    const user = userEvent.setup();
    openMarket('/marketplace?search=ring&category=Jewelry&subcategory=Ring&rarity=4&sort=price_asc');
    await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', search: 'ring', category: 'Jewelry', subcategory: 'Ring', rarity: '4', sort: 'price_asc' });
    await user.click(screen.getByLabelText('Go to next page'));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 20 })));
    await user.click(screen.getByRole('button', { name: 'Materials' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'Materials', offset: 0 })));
    expect(api.fetchMarketListings.mock.lastCall[0]).not.toHaveProperty('subcategory');
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Deals only (17% below typical or better)' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith(expect.objectContaining({ min_value_index: 1.2 })));
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', sort: 'newest' }));
  });

  it('offers only the filters that fit the category, and drops a trait that doesn’t', async () => {
    api.fetchTaxonomy.mockResolvedValue({ Weapons: [], Apparel: [], Materials: [] });
    openMarket('/marketplace?trait=Precise');
    await userEvent.click(await screen.findByRole('button', { name: /^Filters/ }));
    const shown = () => ['Trait', 'Slot', 'Weight', 'Weapon'].filter(name => screen.queryByRole('combobox', { name }));
    expect(shown()).toEqual(['Trait', 'Slot', 'Weight', 'Weapon']);
    await userEvent.click(screen.getByRole('button', { name: 'Apparel' }));
    expect(shown()).toEqual(['Trait', 'Slot', 'Weight']);
    // A weapon trait finds no armor, so it goes too.
    expect(screen.getByRole('combobox', { name: 'Trait' })).toHaveValue('');
    expect([...screen.getByRole('combobox', { name: 'Slot' }).options].map(option => option.text)).toEqual(['Any', 'Head', 'Chest', 'Shoulders', 'Hands', 'Waist', 'Legs', 'Feet']);
    await userEvent.click(screen.getByRole('button', { name: 'Weapons' }));
    expect(shown()).toEqual(['Trait', 'Slot', 'Weapon']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Weapon' }), 'Inferno staff');
    expect(screen.getByRole('button', { name: /^Weapon: Inferno staff ?, remove filter$/ })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Materials' }));
    expect(shown()).toEqual([]);
    expect(screen.queryByRole('textbox', { name: 'Set name' })).toBeNull();
  });

  it('opens legacy catalog links as listings without losing other query parameters', async () => {
    openMarket({ pathname: '/marketplace', search: '?view=catalog&search=ring&category=Jewelry&subcategory=Ring&rarity=4&trait=Infused&location=Summerset&sort=price_asc&source=bookmark', hash: '#offers', state: { from: '/characters' } });
    await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', search: 'ring', category: 'Jewelry', subcategory: 'Ring', rarity: '4', trait: 'Infused', location: 'Summerset', sort: 'price_asc' });
    const location = new URL(screen.getByLabelText('Current location').textContent, 'https://example.test');
    expect(Object.fromEntries(location.searchParams)).toEqual({ server: 'NA', platform: 'PC', view: 'listings', search: 'ring', category: 'Jewelry', subcategory: 'Ring', rarity: '4', trait: 'Infused', location: 'Summerset', sort: 'price_asc', source: 'bookmark' });
    expect(location.hash).toBe('#offers');
    expect(screen.getByLabelText('Current location')).toHaveAttribute('data-route-state', JSON.stringify({ from: '/characters' }));
    expect(screen.getByRole('heading', { name: 'Prices', level: 1 })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('combobox', { name: 'Trait' })).toHaveValue('Infused');
    expect(screen.getByRole('combobox', { name: 'Last seen' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Item catalog' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Marketplace view' })).not.toBeInTheDocument();
    expect(api.fetchCatalogItems).not.toHaveBeenCalled();
  });

  it('shows the listing empty state for legacy catalog links, without requesting catalog items', async () => {
    api.fetchMarketListings.mockResolvedValue({ listings: [], total: 0 });
    openMarket('/marketplace?view=catalog');
    expect(await screen.findByText('No listings yet')).toBeVisible();
    expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', sort: 'newest' });
    expect(screen.queryByText(/No Catalog Items/)).not.toBeInTheDocument();
    expect(api.fetchCatalogItems).not.toHaveBeenCalled();
  });

  it('applies legacy catalog presets to listings and saves new presets with the listings view', async () => {
    const user = userEvent.setup();
    auth.user = { id: 1 };
    const filters = { view: 'catalog', search: 'ring', category: 'Jewelry', subcategory: 'Ring', rarity: '4', trait: 'Infused', location: 'Summerset', guild: 'Lost Ark', max_age: '7', sort: 'price_asc', deals_only: true, server: 'EU', platform: 'PlayStation' };
    api.fetchSavedSearches.mockResolvedValue({ success: true, saved_searches: [{ id: 1, name: 'Legacy search', filter_params: filters }] });
    api.createSavedSearch.mockImplementation(async (name, filter_params) => ({ success: true, saved_search: { id: 2, name, filter_params } }));
    openMarket();
    await user.click(screen.getByRole('button', { name: 'Saved searches' }));
    await user.click(await screen.findByRole('button', { name: 'Apply Legacy search' }));
    expect(screen.getByRole('heading', { name: /No PlayStation Europe listings yet/ })).toBeVisible();
    expect(api.fetchMarketListings.mock.calls.every(([params]) => params.platform === 'PC' && params.server === 'NA')).toBe(true);
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('combobox', { name: 'Last seen' })).toHaveValue('7');
    expect(screen.getByRole('checkbox', { name: /Deals only/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save this search' }));
    await user.clear(screen.getByRole('textbox', { name: 'Search name' }));
    await user.type(screen.getByRole('textbox', { name: 'Search name' }), 'Current search');
    await user.click(screen.getByRole('button', { name: 'Save search' }));
    expect(api.createSavedSearch).toHaveBeenCalledWith('Current search', { ...filters, view: 'listings', set: '', slot: '', weight: '', weapon: '', min_value_index: '1.2' });
    expect(api.fetchCatalogItems).not.toHaveBeenCalled();
  });

  it('retains the name-as-item-search fallback for a legacy catalog-only preset', async () => {
    const user = userEvent.setup();
    auth.user = { id: 1 };
    api.fetchSavedSearches.mockResolvedValue({ success: true, saved_searches: [{ id: 1, name: 'ring', filter_params: { view: 'catalog' } }] });
    openMarket();
    await user.click(screen.getByRole('button', { name: 'Saved searches' }));
    await user.click(await screen.findByRole('button', { name: 'Apply ring' }));
    await waitFor(() => expect(api.fetchMarketListings).toHaveBeenLastCalledWith({ limit: 20, offset: 0, platform: 'PC', server: 'NA', search: 'ring', sort: 'newest' }));
    expect(api.fetchCatalogItems).not.toHaveBeenCalled();
  });

  it('preserves saved-search submit, apply, pin, and delete callbacks', async () => {
    const user = userEvent.setup();
    const search = { id: 1, name: 'tide', is_pinned: false, filter_params: { search: 'tide' } };
    const callbacks = { onSave: vi.fn().mockResolvedValue(true), onApply: vi.fn(), onTogglePin: vi.fn(), onDelete: vi.fn() };
    render(<SavedSearchesCard user={{ id: 1 }} searches={[search]} {...callbacks} />);
    await user.clear(screen.getByRole('textbox', { name: 'Search name' }));
    await user.type(screen.getByRole('textbox', { name: 'Search name' }), 'Materials');
    await user.click(screen.getByRole('button', { name: 'Save search' }));
    expect(callbacks.onSave).toHaveBeenCalledWith('Materials');
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
    await user.click(screen.getByRole('button', { name: 'Apply tide' }));
    expect(callbacks.onApply).toHaveBeenCalledWith(search);
    await user.click(screen.getByRole('button', { name: 'Pin tide' }));
    await user.click(screen.getByRole('button', { name: 'Delete tide' }));
    expect(callbacks.onTogglePin).toHaveBeenCalledWith(search);
    expect(callbacks.onDelete).toHaveBeenCalledWith(search);
  });

  it('renders trait badge and displays trait description in detail panel', async () => {
    const user = userEvent.setup();
    const traitedItem = {
      listing_id: 10000999,
      game_item_id: 1129,
      item_name: "Rubedite Cuirass",
      item_category: "Armor",
      item_subcategory: "Heavy Armor",
      item_icon: "gear_rubedite_cuirass.png",
      price: 5000,
      quantity: 1,
      active_stacks: 1,
      quality: 4,
      trait_id: 18,
      trait_name: "Divines",
      trait_description: "Increases Mundus Stone effects by up to 9.1%.",
      seller_name: "@Crafter",
      guild_name: "Lost Ark",
      location: "Gonfalon Bay",
      discovered_at: "2026-09-03 01:30:58",
      typical_price: null,
      price_sample_count: 1,
      value_index: null,
      item_metadata: {}
    };
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [traitedItem] });
    openMarket();
    const card = await screen.findByRole('button', { name: 'Details for Rubedite Cuirass' });
    expect(within(card.closest('tr')).getByText(/Divines/)).toBeVisible();

    await user.click(card);
    const detail = screen.getByRole('dialog');
    expect(within(detail).getByText('Divines')).toBeVisible();
    expect(within(detail).getByText(/Increases Mundus Stone effects/)).toBeVisible();
  });

  it('shows a typical price only when there is enough data', async () => {
    const user = userEvent.setup();
    const seen = Date.UTC(2026, 10, 2, 12) / 1000;
    const offers = [
      { ...ring, listing_id: 1, item_name: 'Common Ring', price: 80, total_price: 80, quantity: 1, typical_price: 100, typical_low_price: 60, typical_high_price: 150, price_sample_count: 12, price_first_seen_at: seen, price_last_seen_at: seen + 86400 * 20 },
      { ...ring, listing_id: 2, item_name: 'Rare Ring', price: 80, total_price: 80, quantity: 1, typical_price: null, price_sample_count: 2 },
    ];
    api.fetchMarketListings.mockResolvedValue({ total: 2, listings: offers });
    openMarket();
    await user.click(await screen.findByRole('button', { name: 'Details for Common Ring' }));
    const price = screen.getByRole('region', { name: 'Typical price' });
    expect(price).toHaveTextContent('100g each (this is 20% lower)');
    expect(price).toHaveTextContent('60g – 150g');
    expect(price).toHaveTextContent('From 12 listings seen from');
    expect(price).not.toHaveTextContent(/sold|sale/i);
    await user.click(screen.getByRole('button', { name: 'Close listing' }));
    await user.click(screen.getByRole('button', { name: 'Details for Rare Ring' }));
    expect(screen.queryByRole('region', { name: 'Typical price' })).not.toBeInTheDocument();
    expect(screen.getByText('Not enough data for a typical price yet. 2 listings seen.')).toBeVisible();
  });

  it('renders trait name from item_metadata fallback and above trait description', async () => {
    const user = userEvent.setup();
    const catalogTraitedItem = {
      listing_id: 10000998,
      game_item_id: 45348,
      item_name: "homespun shoes^p",
      item_category: "Apparel",
      item_subcategory: "Light Armor",
      item_icon: "gear_breton_light_feet_a.png",
      price: 9,
      quantity: 1,
      active_stacks: 1,
      quality: 1,
      trait_id: 0,
      seller_name: "@ADS8688",
      guild_name: "Lost Ark",
      location: "Gonfalon Bay, High Isle",
      discovered_at: "2026-09-03 01:30:58",
      typical_price: null,
      price_sample_count: 1,
      value_index: null,
      item_metadata: {
        trait_id: 20,
        trait_description: "Increases inspiration gained from deconstruction of this item by 280-300%, and gain additional refined material upon deconstruction of this item."
      }
    };
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [catalogTraitedItem] });
    openMarket();
    const card = await screen.findByRole('button', { name: 'Details for homespun shoes' });
    expect(within(card.closest('tr')).getByText('homespun shoes')).toBeVisible();
    expect(screen.queryByText(/homespun shoes\^p/)).not.toBeInTheDocument();
    expect(within(card.closest('tr')).getByText(/Intricate/)).toBeVisible();

    await user.click(card);
    const detail = screen.getByRole('dialog');
    expect(within(detail).getByText('homespun shoes')).toBeVisible();
    expect(within(detail).getByText('Intricate')).toBeVisible();
    expect(within(detail).getByText(/Increases inspiration gained from deconstruction/)).toBeVisible();
  });

  it('strips ESO grammatical suffixes like ^n, ^p, and ^ns from item titles and search command', async () => {
    const user = userEvent.setup();
    const suffixItems = [
      {
        listing_id: 10000801,
        game_item_id: 45348,
        item_name: "homespun shoes^p",
        item_category: "Apparel",
        price: 10,
        quantity: 1,
        active_stacks: 1,
        quality: 1,
        trait_id: 20,
        trait_name: "Intricate",
        seller_name: "@Tester",
        guild_name: "Lost Ark",
        location: "Gonfalon Bay"
      },
      {
        listing_id: 10000802,
        game_item_id: 45349,
        item_name: "oak bow^n",
        item_category: "Weapon",
        price: 20,
        quantity: 1,
        active_stacks: 1,
        quality: 1,
        trait_id: 6,
        trait_name: "Training",
        seller_name: "@Tester",
        guild_name: "Lost Ark",
        location: "Gonfalon Bay"
      }
    ];
    api.fetchMarketListings.mockResolvedValue({ total: 2, listings: suffixItems });
    openMarket();

    const shoesCard = await screen.findByRole('button', { name: 'Details for homespun shoes' });
    expect(within(shoesCard.closest('tr')).getByText('homespun shoes')).toBeVisible();
    expect(screen.queryByText(/homespun shoes\^p/)).not.toBeInTheDocument();

    const bowCard = await screen.findByRole('button', { name: 'Details for oak bow' });
    expect(within(bowCard.closest('tr')).getByText('oak bow')).toBeVisible();
    expect(screen.queryByText(/oak bow\^n/)).not.toBeInTheDocument();

    await user.click(shoesCard);
    const detail = screen.getByRole('dialog');
    expect(within(detail).getByText('homespun shoes')).toBeVisible();

    await user.click(within(detail).getByRole('button', { name: 'Copy item name' }));
    expect(await navigator.clipboard.readText()).toBe('homespun shoes');
  });

  it('preserves exact stack purchase prices and fractional unit prices without rounding inflation (#138)', async () => {
    const user = userEvent.setup();
    const lockpicks = {
      listing_id: 10000999,
      game_item_id: 1234,
      item_name: 'Lockpicks',
      item_category: 'Consumables',
      price: 3.72,
      total_price: 744,
      quantity: 200,
      active_stacks: 1,
      quality: 1,
      seller_name: '@Locksmith',
      guild_name: 'Thieves Guild',
      location: "Abah's Landing",
      discovered_at: '2026-09-19 20:00:00',
    };
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [lockpicks] });
    openMarket();

    const offer = await screen.findByRole('button', { name: 'Details for Lockpicks' });
    // Unit price displays 3.72g / item, stack price displays exact 744g / stack (not 800g)
    expect(offer.closest('tr')).toHaveTextContent('3.72g');
    expect(offer.closest('tr')).toHaveTextContent('744g');

    await user.click(offer);
    const detail = screen.getByRole('dialog');
    expect(within(detail).getByText('Price each').parentElement).toHaveTextContent('3.72g');
    expect(within(detail).getByText('Total').parentElement).toHaveTextContent('744g for 200');
    expect(detail).not.toHaveTextContent('800g');
  });
});

describe('listing table', () => {
  it('sorts from the column headings and reports the direction', async () => {
    const user = userEvent.setup();
    openMarket();
    await screen.findByRole('table', { name: 'Listings' });
    expect(screen.getByRole('columnheader', { name: 'Last seen' })).toHaveAttribute('aria-sort', 'descending');
    await user.click(screen.getByRole('button', { name: 'Price each' }));
    expect(currentParams().get('sort')).toBe('price_asc');
    expect(screen.getByRole('columnheader', { name: 'Price each' })).toHaveAttribute('aria-sort', 'ascending');
    await user.click(screen.getByRole('button', { name: 'Price each' }));
    expect(currentParams().get('sort')).toBe('price_desc');
    expect(screen.getByRole('columnheader', { name: 'Price each' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: 'Last seen' })).not.toHaveAttribute('aria-sort');
  });

  it('counts hidden filters on the button, and separates no matches from no data', async () => {
    api.fetchMarketListings.mockResolvedValue({ listings: [], total: 0 });
    openMarket('/marketplace?search=ring&trait=Infused&rarity=4&deals=1');
    expect(await screen.findByText('No matches')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Filters (3)' })).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('marketplace release states', () => {
  it.each(['Xbox-NA', 'Xbox-EU', 'PlayStation-NA', 'PlayStation-EU', 'PC-EU'])('keeps %s visible and skips the listings request', async market => {
    const [platform, server] = market.split('-');
    openMarket(`/marketplace?platform=${platform}&server=${server}&search=ring`);
    expect(screen.getByRole('combobox', { name: 'Server' })).toHaveValue(market);
    expect(screen.getByRole('heading', { name: /listings yet/ })).toBeVisible();
    expect(api.fetchMarketListings).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Show North America' }));
    expect(api.fetchMarketListings).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ platform: 'PC', server: 'NA', search: 'ring' }));
  });

  it('preserves complete unsupported search context for a guest entering sign-in', async () => {
    openMarket('/marketplace?server=EU&platform=Xbox&search=ring&sort=stack_asc&page=2#offers');
    await userEvent.click(screen.getByRole('button', { name: 'Save this search' }));
    const from = JSON.parse(screen.getByLabelText('Current location').dataset.routeState).from;
    expect(from.pathname).toBe('/marketplace');
    expect(Object.fromEntries(new URLSearchParams(from.search))).toEqual({ server: 'EU', platform: 'Xbox', search: 'ring', sort: 'stack_asc', page: '2' });
    expect(from.hash).toBe('#offers');
  });

  it('allows selection when copying fails, and shows unknown observation time', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
    api.fetchMarketListings.mockResolvedValue({ total: 1, listings: [{ ...ring, discovered_at: 'invalid', location: null }] });
    openMarket();
    const details = await screen.findByRole('button', { name: 'Details for Coup De Grâce Ring' });
    expect(details.closest('tr')).toHaveTextContent('Unknown');
    expect(details.closest('tr')).toHaveTextContent('Unknown location');
    await user.click(details);
    await user.click(screen.getByRole('button', { name: 'Copy item name' }));
    expect(screen.getByLabelText('Item name to copy')).toHaveValue('Coup De Grâce Ring');
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
  });

  it('waits for the shopper before applying an auto-refresh that changes row order', async () => {
    vi.useFakeTimers();
    localStorage.setItem('eso-setting-auto-refresh', '15');
    const other = { ...ring, listing_id: ring.listing_id + 1, total_price: 1550 };
    api.fetchMarketListings.mockResolvedValueOnce({ total: 2, listings: [ring, other] });
    api.fetchMarketListings.mockResolvedValueOnce({ total: 2, listings: [other, ring] });
    openMarket();
    await act(async () => {});
    const trigger = screen.getAllByRole('button', { name: /Details for/ })[0];
    trigger.focus();
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(trigger).toHaveFocus();
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('1,999g');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Show new results' })));
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('1,550g');
  });

  it('keeps a multilingual draft editable and submits a single normalized search', async () => {
    const user = userEvent.setup();
    openMarket();
    const input = screen.getByRole('combobox', { name: 'Item or set name' });
    await user.click(input);
    await user.paste('  Épée de  glace  ');
    expect(input).toHaveValue('  Épée de  glace  ');
    expect(currentParams().has('search')).toBe(false);
    await user.keyboard('{Enter}');
    expect(currentParams().get('search')).toBe('Épée de  glace');
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Épée de  glace');
  });
});
