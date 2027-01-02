import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Home from '../pages/Home';
import fetchCategories, { fetchBuilds, fetchCharacters, fetchMarketListings, fetchSearchSuggestions } from '../api/api';
import { saveLastShopping } from '../lib/shoppingMemory';

vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Main navigation" /> }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ platform: 'PC', serverLocation: 'NA' }) }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../api/api', () => ({ default: vi.fn(), fetchMarketListings: vi.fn(), fetchBuilds: vi.fn(), fetchCharacters: vi.fn(), fetchSearchSuggestions: vi.fn() }));
const example = (id, title, tradeable_items) => ({ id, title, class: 'Templar', role: 'Tank', is_curated: 1, tradeable_items, total_items: 13, pieces: [{ slot_id: 0, item_icon: 'hat.png', quality: 4 }] });
beforeEach(() => {
  auth.user = null;
  localStorage.clear();
  fetchSearchSuggestions.mockReset().mockResolvedValue({ success: true, sets: [], items: [] });
  fetchCategories.mockResolvedValue({ Weapons: [] });
  fetchMarketListings.mockResolvedValue({ total: 0, listings: [] });
  fetchBuilds.mockResolvedValue({ success: true, builds: [example(1, 'Few to buy', 2), example(2, 'Most to buy', 10)] });
  fetchCharacters.mockReset().mockResolvedValue({ success: true, characters: [{ id: 7, name: 'First Hero' }] });
});

function Destination() {
  const location = useLocation();
  return <output aria-label="Destination">{location.pathname}{location.search}</output>;
}

it('opens the chosen market and category, and accepts a search using Enter', async () => {
  fetchCategories.mockResolvedValue({ Weapons: [], Materials: [] });
  const user = userEvent.setup();
  render(<MemoryRouter><Home /><Destination /></MemoryRouter>);
  const category = await screen.findByRole('link', { name: 'Weapons' });
  expect(category).toHaveAttribute('href', '/marketplace?platform=PC&server=NA&category=Weapons');
  await user.type(screen.getByRole('combobox', { name: 'Item or set name' }), 'Grâce Ring{Enter}');
  expect(screen.getByLabelText('Destination')).toHaveTextContent('/marketplace?platform=PC&server=NA&search=Gr%C3%A2ce+Ring');
});

it('keeps search available when category lookup fails', async () => {
  fetchCategories.mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByText(/Couldn’t load categories/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled();
});

it('lists the newest listings and links each one to its search', async () => {
  fetchCategories.mockResolvedValue({ Weapons: [] });
  fetchMarketListings.mockResolvedValue({ total: 1, listings: [{ listing_id: 1, item_name: 'Lockpicks', game_item_id: 30357, server: 'NA', price: 3.72, quantity: 200, total_price: 744, quality: 1 }] });
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Lockpicks' })).toHaveAttribute('href', '/items/30357?server=NA&quality=1');
  expect(screen.getByRole('table', { name: 'Newest listings' })).toHaveTextContent('744g');
});

it('takes signed-out visitors straight to a build with prices, the easiest to buy first', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const links = (await screen.findAllByRole('link', { name: /to buy$/ }));
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/builds/2', '/builds/1']);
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

it('still works when builds can’t be loaded', async () => {
  fetchBuilds.mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Weapons' })).toBeVisible();
  expect(screen.queryByText('Shop for a build')).not.toBeInTheDocument();
});
