import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import ItemPage from '../pages/ItemPage';
import { MarketTable, TypicalPrice } from '../components/MarketOffer';
import { dayRuns, linesFromParam, linesToParam, priceTicks } from '../lib/priceGraph';

const api = vi.hoisted(() => ({ fetchItemMarket: vi.fn() }));
vi.mock('../api/api', () => api);
vi.mock('../components/ui/navbar', () => ({ default: () => <nav /> }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ serverLocation: 'NA' }) }));

const variant = changes => ({ game_item_id: 5, quality: 4, trait_id: 18, trait_name: 'Divines', level: 50, price_sample_count: 9, typical_price: 1200, typical_low_price: 900, typical_high_price: 2000, price_first_seen_at: 1790000000, price_last_seen_at: 1790400000, ...changes });
const VARIANTS = [variant(), variant({ quality: 5 }), variant({ game_item_id: 6, trait_id: 13, trait_name: 'Reinforced', quality: 5 })];
const HISTORY = [
  { date: '2026-12-01', average: 1000, lowest: 800, highest: 90000, listings: 3 },
  { date: '2026-12-02', average: 1200.4, lowest: 900, highest: 1500, listings: 1 },
  { date: '2026-12-05', average: 1100, lowest: 700, highest: 1600, listings: 2 },
];
const answer = changes => ({ success: true, server: 'NA', item: { game_item_id: 5, item_name: 'Test Robe', item_rarity: 5, item_subcategory: 'Light Armor', trait_id: 18, item_metadata: { set: { name: 'Test Set', bonuses: ['(2 items) Adds 100 Health'] } } },
  variants: VARIANTS, chosen: VARIANTS[0], history: HISTORY, ignored: 0, total: 1,
  listings: [{ listing_id: -1, game_item_id: 5, item_name: 'Test Robe', quality: 4, trait_id: 18, price: 1100, total_price: 1100, quantity: 1, guild_name: 'Shop Guild', location: 'Vivec City', discovered_at: '2026-12-05 10:00:00' }],
  builds: [{ id: 3, title: 'Healer', class: 'All', role: 'Healer', slot_name: 'Chest' }], ...changes });

function Address() { const { pathname, search } = useLocation(); return <output aria-label="Address">{pathname + search}</output>; }
const open = (path = '/items/5') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/items/:itemId" element={<ItemPage />} /></Routes><Address /></MemoryRouter>);
const drawn = () => [...document.querySelectorAll('[data-line]')].map(line => line.dataset.line);

beforeEach(() => { api.fetchItemMarket.mockReset().mockResolvedValue(answer()); });

describe('item page', () => {
  it('shows the item, its typical price, what is for sale and the builds using it', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Test Robe', level: 1 })).toHaveClass('quality-4');
    expect(screen.getByRole('link', { name: 'Test Set' })).toHaveAttribute('href', '/sets/Test%20Set');
    expect(screen.getByRole('region', { name: 'Typical price' })).toHaveTextContent('1,200g each');
    expect(screen.getByRole('link', { name: 'Healer' })).toHaveAttribute('href', '/builds/3');
    await userEvent.click(within(screen.getByRole('table', { name: 'For sale now' })).getByRole('button', { name: 'Details for Test Robe' }));
    expect(within(screen.getByRole('dialog')).queryByRole('link', { name: 'Price history' })).not.toBeInTheDocument();
  });

  it('keeps the other choices when one changes, and moves to the item with that trait', async () => {
    open('/items/5?lines=lowest');
    fireEvent.change(await screen.findByRole('combobox', { name: 'Trait' }), { target: { value: '13' } });
    expect(screen.getByLabelText('Address')).toHaveTextContent('/items/6?server=NA&quality=5&trait=13&level=50&lines=lowest');
    await waitFor(() => expect(api.fetchItemMarket).toHaveBeenLastCalledWith('6', 'server=NA&quality=5&trait=13&level=50'));
    expect(screen.queryByRole('combobox', { name: 'Item level' })).not.toBeInTheDocument();
  });

  it('says when nothing was seen, when a combination is missing and when loading fails', async () => {
    api.fetchItemMarket.mockResolvedValueOnce(answer({ variants: [], chosen: null, history: [], listings: [], total: 0, builds: [] }));
    const first = open();
    expect(await screen.findByText(/Nobody has shared a listing/)).toBeVisible();
    expect(screen.getByText(/^None for sale right now/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Request it from other players' })).toHaveAttribute('href', expect.stringMatching(/^\/requests\/new\?server=NA&item=/));
    first.unmount();
    api.fetchItemMarket.mockResolvedValueOnce(answer({ variants: [], chosen: null, history: [], listings: [], total: 0, builds: [] }));
    const europe = open('/items/5?server=EU');
    await userEvent.click(await screen.findByRole('button', { name: 'Show North America' }));
    expect(screen.getByLabelText('Address')).toHaveTextContent('server=NA');
    europe.unmount();
    api.fetchItemMarket.mockResolvedValueOnce(answer({ chosen: null, history: [], listings: [], total: 0 }));
    const second = open('/items/5?quality=1');
    await userEvent.click(await screen.findByRole('button', { name: 'Show the most common one' }));
    expect(screen.getByLabelText('Address')).toHaveTextContent('quality=4');
    second.unmount();
    api.fetchItemMarket.mockResolvedValueOnce({ success: false, error: 'Item not found.' });
    const third = open();
    expect(await screen.findByRole('alert')).toHaveTextContent('No such item');
    expect(screen.getByRole('combobox', { name: 'Item or set name' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    third.unmount();
    api.fetchItemMarket.mockResolvedValueOnce({ success: false, error: 'The server is busy.' });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is busy.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Test Robe' })).toBeVisible();
  });
});

describe('price graph', () => {
  const line = name => screen.getByRole('switch', { name });

  it('starts with the average only, and keeps each switch in the link', async () => {
    open();
    await screen.findByRole('slider', { name: 'Day' });
    expect(['Average', 'Lowest', 'Highest'].map(name => line(name).getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(drawn()).toEqual(['average']);
    await userEvent.click(line('Highest'));
    await userEvent.click(line('Lowest'));
    expect(drawn().sort()).toEqual(['average', 'highest', 'lowest']);
    expect(screen.getByLabelText('Address')).toHaveTextContent('lines=average%2Clowest%2Chighest');
    await userEvent.click(line('Average'));
    await userEvent.click(line('Lowest'));
    expect(drawn()).toEqual(['highest']);
    await userEvent.click(line('Highest'));
    expect(screen.getByText('Switch on a line to see prices.')).toBeVisible();
    await userEvent.click(line('Average'));
    expect(screen.getByLabelText('Address')).toHaveTextContent(/^\/items\/5$/);
    expect(api.fetchItemMarket).toHaveBeenCalledTimes(1);
  });

  it('crosses days without listings with a dotted line only, and says so', async () => {
    open();
    await screen.findByRole('slider');
    const average = document.querySelector('[data-line=average]');
    expect(average.querySelectorAll('path:not(.price-gap)')).toHaveLength(1);
    expect(average.querySelectorAll('.price-gap')).toHaveLength(1);
    expect(screen.getByText(/Dotted lines cross days without listings/)).toBeVisible();
    expect(average.querySelectorAll('circle:not(.price-dot)')).toHaveLength(1);
  });

  it('reads out each day by keyboard and lists the same numbers in a table', async () => {
    open('/items/5?lines=average,lowest');
    const slider = await screen.findByRole('slider', { name: 'Day' });
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringMatching(/Dec 5, 2026: average 1,100g, lowest 700g, 2 listings/));
    slider.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringMatching(/Dec 2, 2026: average 1,200g, lowest 900g, 1 listing$/));
    await userEvent.keyboard('{Home}{ArrowLeft}');
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    await userEvent.click(screen.getByText('Show the numbers'));
    expect(screen.getByRole('row', { name: 'Dec 1, 2026 1,000 800 90,000 3' })).toBeVisible();
  });

  it('does not draw a line from a single day', async () => {
    api.fetchItemMarket.mockResolvedValue(answer({ history: HISTORY.slice(0, 1) }));
    open();
    expect(await screen.findByText(/Seen on one day so far/)).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('scales to the lines that are on and reads any link', () => {
    expect(Math.max(...priceTicks(HISTORY, ['average']))).toBeLessThan(2000);
    expect(Math.max(...priceTicks(HISTORY, ['average', 'highest']))).toBeGreaterThanOrEqual(90000);
    expect(priceTicks([{ average: 5 }, { average: 5 }], ['average']).length).toBeGreaterThan(1);
    expect(priceTicks([{ average: 0.3 }, { average: 0.7 }], ['average']).at(-1)).toBeGreaterThanOrEqual(0.7);
    expect(dayRuns(HISTORY)).toEqual([[0, 1], [2]]);
    expect([linesFromParam(null), linesFromParam('none'), linesFromParam('highest,junk')]).toEqual([['average'], [], ['highest']]);
    expect([linesToParam(['average']), linesToParam([]), linesToParam(['highest', 'average'])]).toEqual([null, 'none', 'average,highest']);
  });
});

it('places each price for sale on the usual range, and counts the ones too high to fit', async () => {
  const listing = (listing_id, price) => ({ ...answer().listings[0], listing_id, price, total_price: price });
  api.fetchItemMarket.mockResolvedValue(answer({ listings: [listing(1, 800), listing(2, 1400), listing(3, 90000)], total: 3 }));
  open();
  const scale = (await screen.findByText('1 listing costs too much to fit here.')).closest('.price-scale');
  const places = selector => [...scale.querySelectorAll(`.price-track ${selector}`)].map(mark => Math.round(parseFloat(mark.style.left)));
  expect(places('i').sort((a, b) => a - b)).toEqual([0, 50]);
  expect(places('.price-typical')).toEqual([33]);
  const [, second] = within(screen.getByRole('table', { name: 'For sale now' })).getAllByRole('button');
  fireEvent.focus(second);
  expect(places('.is-pointed')).toEqual([50]);
  fireEvent.blur(second);
  expect(places('.is-pointed')).toEqual([]);
});

it('rounds a typical price to whole gold, except for very cheap items', () => {
  const view = typical_price => render(<TypicalPrice item={{ typical_price, typical_low_price: typical_price, typical_high_price: typical_price, price_sample_count: 5, price_first_seen_at: 1, price_last_seen_at: 1 }} />);
  const first = view(22395.5);
  expect(first.container).toHaveTextContent('22,396g each');
  first.unmount();
  expect(view(2.5).container).toHaveTextContent('2.5g each');
});

it('marks single items, traits and stack sizes, so phones show each price once', () => {
  const offer = changes => ({ game_item_id: 5, item_name: 'Test Wax', quality: 4, price: 10, total_price: 10, quantity: 1, guild_name: 'Shop Guild', location: 'Vivec City', ...changes });
  render(<MarketTable label="Offers" linkFor={() => '/'} items={[offer({ listing_id: 1, trait_name: 'Divines' }), offer({ listing_id: 2, quantity: 20, total_price: 200 }), offer({ listing_id: 3, level: 20 }), offer({ listing_id: 4, level: 20, trait_name: 'Divines' })]} />, { wrapper: MemoryRouter });
  const [, one, stack, low, both] = screen.getAllByRole('row');
  expect(one).toHaveClass('is-one', 'has-trait');
  expect(one).toHaveTextContent(/Vivec City.*Shop Guild/);
  expect(stack.className).toBe('');
  expect(low.querySelector('.cell-trait')).toHaveTextContent('Level 20');
  expect(both.querySelector('.cell-trait')).toHaveTextContent('Divines, level 20');
  expect(stack.querySelector('.cell-total')).toHaveAttribute('data-quantity', '20');
});
