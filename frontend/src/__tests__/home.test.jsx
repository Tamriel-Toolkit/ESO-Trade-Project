import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Home from '../pages/Home';
import { fetchBuildCosts, fetchBuildGearDiff, fetchBuilds, fetchCharacters, fetchMarketListings, fetchSearchSuggestions, fetchTradeRequests } from '../api/api';
import { saveLastShopping } from '../lib/shoppingMemory';

vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Main navigation" /> }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ platform: 'PC', serverLocation: 'NA' }) }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../api/api', () => ({ default: vi.fn(), fetchMarketListings: vi.fn(), fetchBuilds: vi.fn(), fetchBuildCosts: vi.fn(), fetchBuildGearDiff: vi.fn(), fetchCharacters: vi.fn(), fetchSearchSuggestions: vi.fn(), fetchTradeRequests: vi.fn(), fetchSavedSearches: async () => ({ saved_searches: [] }), fetchPriceChanges: async () => ({ success: false }) }));
const example = (id, title, tradeable_items) => ({ id, title, class: 'Templar', role: 'Tank', is_curated: 1, tradeable_items, total_items: 13, pieces: [{ slot_id: 0, item_icon: 'hat.png', quality: 4 }] });
beforeEach(() => {
  auth.user = null;
  auth.loading = false;
  localStorage.clear();
  fetchSearchSuggestions.mockReset().mockResolvedValue({ success: true, sets: [], items: [] });
  fetchMarketListings.mockResolvedValue({ total: 0, listings: [] });
  fetchTradeRequests.mockResolvedValue({ requests: [], total: 0 });
  fetchBuilds.mockResolvedValue({ success: true, builds: [example(1, 'Few to buy', 2), example(2, 'Most to buy', 10)] });
  fetchBuildCosts.mockReset().mockResolvedValue({ success: false });
  fetchBuildGearDiff.mockReset().mockResolvedValue({ success: false });
  fetchCharacters.mockReset().mockResolvedValue({ success: true, characters: [{ id: 7, name: 'First Hero' }] });
});

function Destination() {
  const location = useLocation();
  return <output aria-label="Destination">{location.pathname}{location.search}</output>;
}

it('opens the chosen market and category, and accepts a search using Enter', async () => {
  const user = userEvent.setup();
  render(<MemoryRouter><Home /><Destination /></MemoryRouter>);
  const category = await screen.findByRole('link', { name: 'Weapons' });
  expect(category).toHaveAttribute('href', '/marketplace?platform=PC&server=NA&category=Weapons');
  await user.type(screen.getByRole('combobox', { name: 'Item or set name' }), 'Grâce Ring{Enter}');
  expect(screen.getByLabelText('Destination')).toHaveTextContent('/marketplace?platform=PC&server=NA&search=Gr%C3%A2ce+Ring');
});

it('shows every category at once and holds the space of the builds until they are there', async () => {
  let arrive;
  fetchBuilds.mockReturnValue(new Promise(resolve => { arrive = resolve; }));
  const { container } = render(<MemoryRouter><Home /></MemoryRouter>);
  expect(within(screen.getByRole('region', { name: 'Categories' })).getAllByRole('link')).toHaveLength(9);
  expect(screen.getByRole('heading', { name: 'Shop for a build' })).toBeVisible();
  expect(container.querySelector('.home-builds.is-waiting')).not.toBeNull();
  await act(async () => arrive({ success: true, builds: [example(1, 'First', 3), example(2, 'Second', 2)] }));
  expect(screen.getByRole('link', { name: 'Second' })).toBeVisible();
  expect(container.querySelector('.is-waiting')).toBeNull();
});

it('lists the newest listings and links each one to its search', async () => {
  fetchMarketListings.mockResolvedValue({ total: 1, listings: [{ listing_id: 1, item_name: 'Lockpicks', game_item_id: 30357, server: 'NA', price: 3.72, quantity: 200, total_price: 744, quality: 1 }] });
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Lockpicks' })).toHaveAttribute('href', '/items/30357?server=NA&quality=1');
  expect(screen.getByRole('table', { name: 'Newest listings' })).toHaveTextContent('744g');
});

it('shows each good deal once, the biggest saving first, and hides them when there are few', async () => {
  const deal = (listing_id, item_name, price, typical_price) => ({ listing_id, game_item_id: listing_id, item_name, price, typical_price, quality: 4, quantity: 1, server: 'NA', location: 'Wayrest' });
  let deals = [deal(1, 'Ash', 9, 20), deal(2, 'Helm', 900, 1500), deal(3, 'Helm', 750, 1500), deal(4, 'Bow', 4000, 6000), deal(5, 'Unknown', 1, null), { ...deal(6, 'Outgrown', 1, 90000), level: 20 }];
  fetchMarketListings.mockImplementation(async params => ({ listings: params.deals_only ? deals : [] }));
  const first = render(<MemoryRouter><Home /></MemoryRouter>);
  const section = within(await screen.findByRole('region', { name: 'Good deals' }));
  expect(section.getAllByRole('listitem').map(row => row.textContent)).toEqual(['Bow4,000g33% below typicalWayrest', 'Helm750g50% below typicalWayrest', 'Ash9g55% below typicalWayrest']);
  expect(section.getByRole('link', { name: 'Helm' })).toHaveAttribute('href', expect.stringContaining('/items/3?'));
  first.unmount();
  deals = deals.slice(0, 3);
  render(<MemoryRouter><Home /></MemoryRouter>);
  await screen.findByText('Most to buy');
  expect(screen.queryByRole('region', { name: 'Good deals' })).toBeNull();
});

it('takes signed-out visitors straight to a build with prices, the easiest to buy first', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  // The first one is on show with its gear, and not listed again.
  expect(await screen.findByRole('link', { name: /Most to buy.*Shopping list$/ })).toHaveAttribute('href', '/builds/2');
  const links = screen.getAllByRole('link', { name: /to buy$/ });
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/builds/1']);
  expect(fetchCharacters).not.toHaveBeenCalled();
  expect(screen.queryByText('Continue')).not.toBeInTheDocument();
});

it('lets a signed-in person continue or start from a character', async () => {
  auth.user = { id: 1 };
  saveLastShopping(1, { build: { id: 2, title: 'Most to buy' }, character: { id: 7, name: 'First Hero' } });
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'First Hero' })).toHaveAttribute('href', '/characters/7');
  expect(screen.getByRole('link', { name: /Continue.*Most to buy.*for First Hero/ })).toHaveAttribute('href', '/builds/2?character=7');
});

it('says what is left to buy beside Continue, counting only what the character needs', async () => {
  auth.user = { id: 1 };
  saveLastShopping(1, { build: { id: 2, title: 'Most to buy' }, character: { id: 7, name: 'First Hero' } });
  fetchBuildCosts.mockImplementation(async (ids, { characterId }) => ({ success: true, costs: characterId === 7 ? { 2: { needed: 4, listed: 3, gold: 900 } } : {} }));
  const first = render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: /Continue.*900g for 3 of 4 pieces left/ })).toHaveAttribute('href', '/builds/2?character=7');
  first.unmount();
  fetchBuildCosts.mockResolvedValue({ success: true, costs: { 2: { needed: 0, listed: 0, gold: 0 } } });
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByText('Every piece is worn')).toBeVisible();
});

it('tells a signed-in person without characters how to add them, but not when they couldn’t be loaded', async () => {
  auth.user = { id: 1 };
  fetchCharacters.mockResolvedValue({ success: true, characters: [] });
  const view = render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Add your characters' })).toHaveAttribute('href', '/characters');
  view.unmount();
  fetchCharacters.mockResolvedValue({ success: false, characters: [] });
  render(<MemoryRouter><Home /></MemoryRouter>);
  await screen.findByText('Most to buy');
  expect(screen.queryByRole('link', { name: 'Add your characters' })).toBeNull();
});

it('still works when builds can’t be loaded', async () => {
  fetchBuilds.mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Weapons' })).toBeVisible();
  expect(screen.queryByText('Shop for a build')).not.toBeInTheDocument();
});

it('shows what each build costs, and how many pieces that covers', async () => {
  let arrive;
  fetchBuildCosts.mockReturnValue(new Promise(resolve => { arrive = resolve; }));
  render(<MemoryRouter><Home /></MemoryRouter>);
  // The builds do not wait for their costs.
  expect(await screen.findByText('10 of 13 pieces can be bought')).toBeVisible();
  // They are asked for right after the builds show.
  await waitFor(() => expect(fetchBuildCosts).toHaveBeenCalledTimes(2));
  expect(fetchBuildCosts).toHaveBeenCalledWith('2', { server: 'NA', characterId: undefined });
  expect(fetchBuildCosts).toHaveBeenCalledWith('1', { server: 'NA', characterId: undefined });
  arrive({ success: true, costs: { 2: { needed: 13, listed: 9, gold: 12300.4 }, 1: { needed: 13, listed: 0, gold: 0 } } });
  const row = title => screen.getByText(title).closest('li, .gear-board');
  expect(await screen.findByText('No pieces for sale now')).toBeVisible();
  expect(row('Most to buy')).toHaveTextContent('12,300g for 9 of 13 pieces');
  expect(row('Few to buy')).toHaveTextContent('No pieces for sale now');
});

it('still lists builds when their costs cannot be loaded', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  await screen.findByText('Most to buy');
  expect(screen.getByText('10 of 13 pieces can be bought')).toBeVisible();
  expect(screen.queryByText(/for sale now/)).toBeNull();
});

it('shows what players want to buy, and nothing when nobody has asked', async () => {
  const first = render(<MemoryRouter><Home /></MemoryRouter>);
  await screen.findByText('Most to buy');
  expect(screen.queryByText('Players want to buy')).toBeNull();
  first.unmount();
  fetchTradeRequests.mockResolvedValue({ requests: [{ id: 4, item_name: 'Dreugh Wax', quality: 5, quantity: 8, offered_gold_price: 5000, category: 'Materials' }], total: 1 });
  render(<MemoryRouter><Home /></MemoryRouter>);
  const item = await screen.findByRole('link', { name: '8 × Dreugh Wax' });
  expect(item).toHaveAttribute('href', '/requests/4');
  expect(item.closest('li')).toHaveTextContent('40,000g');
  expect(fetchTradeRequests).toHaveBeenLastCalledWith(expect.objectContaining({ server: 'NA', status: 'OPEN' }));
});

it('shows a signed-in person the orders that are moving, and only those', async () => {
  auth.user = { id: 1 };
  const order = (id, changes) => ({ id, user_id: 1, item_name: `Item ${id}`, quality: 4, quantity: 1, offered_gold_price: 5, status: 'OPEN', ...changes });
  fetchTradeRequests.mockImplementation(async ({ mine }) => ({ requests: mine ? [
    order(1), order(2, { status: 'IN_PROGRESS', claimed_by_handle: '@Crafter' }), order(3, { status: 'COMPLETED' }),
    order(4, { user_id: 2, status: 'IN_PROGRESS', buyer_display_handle: '@Blake', claim_expires_at: new Date(Date.now() + 5.5 * 3600000).toISOString() }),
    order(5, { user_id: 2, status: 'COMPLETED' })] : [] }));
  render(<MemoryRouter><Home /></MemoryRouter>);
  const list = (await screen.findByRole('heading', { name: 'Your orders' })).closest('section');
  expect([...list.querySelectorAll('li')].map(row => row.textContent)).toEqual([
    'Item 2Claimed by @Crafter, who will mail it to you.', 'Item 3Sent to you. Confirm it when it arrives.', 'Item 4Mail it to @Blake, 5 hr left.']);
});

it('shows which pieces of the last build are worn, and nothing else before it is known who is here', async () => {
  auth.user = { id: 1 };
  saveLastShopping(1, { build: { id: 2, title: 'Most to buy' }, character: { id: 7, name: 'First Hero' } });
  const piece = (slot_id, status) => ({ status, target_item: { slot_id, item_name: `Piece ${slot_id}`, quality: 4 } });
  fetchBuildGearDiff.mockResolvedValue({ success: true, slot_diffs: [piece(0, 'matched'), piece(2, 'missing')] });
  const view = render(<MemoryRouter><Home /></MemoryRouter>);
  const board = await screen.findByRole('link', { name: /Continue/ });
  await waitFor(() => expect(board.querySelectorAll('.is-matched')).toHaveLength(1));
  expect(board.querySelectorAll('.is-missing')).toHaveLength(1);
  expect(fetchBuildGearDiff).toHaveBeenCalledWith(2, 7, 'NA');
  view.unmount();
  auth.user = null;
  auth.loading = true;
  render(<MemoryRouter><Home /></MemoryRouter>);
  await screen.findByText('Few to buy');
  expect(screen.queryByRole('link', { name: /Shopping list$/ })).toBeNull();
});
