import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { PriceChanges } from '../components/items/PriceChanges';

const api = vi.hoisted(() => ({ fetchPriceChanges: vi.fn() }));
vi.mock('@/api/api', () => api);

const today = Math.floor(Date.now() / 86400000);
const item = (game_item_id, item_name, was, price, changes) => ({ game_item_id, item_name, quality: 5, trait_id: 0, level: 1, trait_name: null, item_icon: null, was, price, change: price / was - 1,
  days: [{ day: today - 20, price: was }, { day: today, price }], ...changes });
const show = () => render(<MemoryRouter><PriceChanges server="NA" /></MemoryRouter>);

it('shows what rose and what fell, with the old price, and links to the item', async () => {
  api.fetchPriceChanges.mockResolvedValue({ success: true, up: [item(1, 'Alloy', 100, 150), item(2, 'Ring', 1000, 1200, { trait_name: 'Arcane', level: 20 })], down: [item(3, 'Wax', 200, 150)] });
  show();
  const column = async name => within((await screen.findByRole('heading', { name })).parentElement).getAllByRole('listitem').map(row => row.textContent.replace('\u00a0', ' '));
  expect(await column('Up')).toEqual(['Alloywas 100g+50%150g', 'RingArcane, level 20, was 1,000g+20%1,200g']);
  expect(await column('Down')).toEqual(['Waxwas 200g−25%150g']);
  expect(screen.getByRole('link', { name: 'Alloy' })).toHaveAttribute('href', '/items/1?server=NA&quality=5&trait=0&level=1');
});

it('stays away while there is too little to compare, or when it fails', async () => {
  for (const answer of [{ success: true, up: [item(1, 'Alloy', 100, 150)], down: [] }, { success: false }]) {
    api.fetchPriceChanges.mockClear().mockResolvedValue(answer);
    const { unmount, container } = show();
    await waitFor(() => expect(api.fetchPriceChanges).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    unmount();
  }
});
