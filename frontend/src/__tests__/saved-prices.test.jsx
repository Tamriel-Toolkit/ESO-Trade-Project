import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SavedPrices } from '../components/SavedPrices';
import { forgetShopping } from '../lib/shoppingMemory';

const api = vi.hoisted(() => ({ fetchSavedSearches: vi.fn(), fetchMarketListings: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { id: 5 } }));
vi.mock('@/api/api', () => api);
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));

const saved = (id, name, filter_params) => ({ id, name, filter_params: { server: 'NA', platform: 'PC', ...filter_params } });
const sells = price => api.fetchMarketListings.mockResolvedValue({ total: 3, listings: [{ item_name: 'Ring', price, location: 'Mournhold', quality: 4 }] });
const show = () => render(<MemoryRouter><SavedPrices /></MemoryRouter>);
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 12) }); auth.user = { id: 5 }; localStorage.clear(); api.fetchMarketListings.mockReset(); });
afterEach(() => vi.useRealTimers());

it('shows the cheapest listing of each search, and how it changed since an earlier day', async () => {
  api.fetchSavedSearches.mockResolvedValue({ saved_searches: [saved(1, 'Rings', { slot: 'ring', deals_only: true, min_value_index: '1.5' }), saved(2, 'Europe', { server: 'EU' })] });
  sells(1200);
  const first = show();
  const row = async () => (await screen.findByRole('listitem')).textContent;
  expect(await row()).toBe('Rings3 listings, cheapest in Mournhold1,200g');
  expect(screen.getByRole('link', { name: 'Rings' })).toHaveAttribute('href', '/marketplace?server=NA&platform=PC&slot=ring&sort=price_asc&deals=1&min_value_index=1.5');
  expect(api.fetchMarketListings).toHaveBeenCalledExactlyOnceWith({ server: 'NA', platform: 'PC', slot: 'ring', min_value_index: 1.5, sort: 'price_asc', limit: 1, offset: 0 });
  first.unmount();
  vi.setSystemTime(new Date(2027, 0, 2, 12));
  sells(900);
  for (let visit = 0; visit < 2; visit++) {
    const view = show();
    expect(await row()).toBe('Rings3 listings, cheapest in Mournhold900gdown from 1,200g on Jan 1');
    view.unmount();
  }
  forgetShopping(5);
  show();
  expect(await row()).not.toContain('from');
});

it('says when prices can’t be loaded, instead of that nothing is for sale', async () => {
  api.fetchSavedSearches.mockResolvedValue({ saved_searches: [saved(1, 'Rings')] });
  api.fetchMarketListings.mockResolvedValue({ total: 0, listings: [], error: 'HTTP 429' });
  show();
  expect(await screen.findByText('Couldn’t load prices')).toBeVisible();
  expect(screen.queryByText('Nothing for sale')).toBeNull();
});

it('says when nothing is for sale, and stays away when signed out', async () => {
  api.fetchSavedSearches.mockClear().mockResolvedValue({ saved_searches: [saved(1, 'Rings')] });
  api.fetchMarketListings.mockResolvedValue({ total: 0, listings: [] });
  const view = show();
  expect(await screen.findByText('Nothing for sale')).toBeVisible();
  view.unmount();
  auth.user = null;
  api.fetchSavedSearches.mockClear();
  const { container } = show();
  await waitFor(() => expect(container).toBeEmptyDOMElement());
  expect(api.fetchSavedSearches).not.toHaveBeenCalled();
});
