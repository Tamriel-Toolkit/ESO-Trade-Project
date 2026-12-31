import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import Home from '../pages/Home';
import fetchCategories, { fetchMarketListings } from '../api/api';

vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Main navigation" /> }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ platform: 'PC', serverLocation: 'NA' }) }));
vi.mock('../api/api', () => ({ default: vi.fn(), fetchMarketListings: vi.fn() }));
beforeEach(() => fetchMarketListings.mockResolvedValue({ total: 0, listings: [] }));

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
  await user.type(screen.getByRole('searchbox', { name: 'Item name' }), 'Grâce Ring{Enter}');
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
  fetchMarketListings.mockResolvedValue({ total: 1, listings: [{ listing_id: 1, item_name: 'Lockpicks', price: 3.72, quantity: 200, total_price: 744, quality: 1 }] });
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('link', { name: 'Lockpicks' })).toHaveAttribute('href', '/marketplace?platform=PC&server=NA&search=Lockpicks');
  expect(screen.getByRole('table', { name: 'Newest listings' })).toHaveTextContent('744g');
});
