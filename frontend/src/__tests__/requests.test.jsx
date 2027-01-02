import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { RequestCard } from '../components/requests/RequestCard';
import { requestUrl } from '../lib/requestForm';
import RequestEditor from '../pages/RequestEditor';
import { RequestBoard, RequestDetails } from '../pages/RequestBoard';
import { MyOrders } from '../pages/MyOrders';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 1, eso_handle: '@Blake' } },
  fetchTradeRequests: vi.fn(), fetchTradeRequest: vi.fn(), fetchTradeRequestStats: vi.fn(), createTradeRequest: vi.fn(),
  fetchCraftableSets: vi.fn(), fetchSets: vi.fn(), fetchItemMarket: vi.fn(), apiFetch: vi.fn(),
  claimTradeRequest: vi.fn(), unclaimTradeRequest: vi.fn(), completeTradeRequest: vi.fn(),
  fulfillTradeRequest: vi.fn(), cancelTradeRequest: vi.fn(),
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ serverLocation: 'NA' }) }));
vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Main navigation" /> }));
vi.mock('../api/api', () => mocks);

// Isolated request contract fixture based on the owner's request-board screenshot.
// No market listings are seeded or sent to a real API.
const request = {
  id: 1, user_id: 1, claimed_by_user_id: 2, buyer_display_handle: '@Blake',
  claimed_by_handle: '@Crafter', request_type: 'CRAFTING', server: 'NA', status: 'OPEN',
  item_name: "Jade General’s Helm", set_name: 'Green Pact', quality: 5, trait_name: 'Divines',
  style_name: 'Any Style', cp_req: 160, quantity: 1, offered_gold_price: 70000,
  icon_url: 'gear_breton_light_head_a.png',
};

beforeEach(() => {
  mocks.auth.user = { id: 1, eso_handle: '@Blake' };
  mocks.fetchTradeRequests.mockResolvedValue({ requests: [], total: 0 });
  mocks.fetchTradeRequestStats.mockResolvedValue({ total_open: 0, total_in_progress: 0 });
  mocks.fetchCraftableSets.mockResolvedValue([]);
  mocks.fetchSets.mockResolvedValue({ success: true, sets: [] });
  mocks.fetchItemMarket.mockResolvedValue({ success: true, chosen: null, listings: [] });
  mocks.createTradeRequest.mockResolvedValue({ success: true, request_id: 31 });
  mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) });
});

function card(props = {}) {
  const handlers = { onClaim: vi.fn(), onUnclaim: vi.fn(), onComplete: vi.fn(), onFulfill: vi.fn(), onCancel: vi.fn() };
  render(<MemoryRouter><RequestCard request={request} currentUser={{ id: 1 }} {...handlers} {...props} /></MemoryRouter>);
  return handlers;
}

describe('request-card role and value parity', () => {
  it.each([
    ['OPEN', 1, 'Cancel request', 'onCancel'],
    ['OPEN', 3, 'Claim order', 'onClaim'],
    ['IN_PROGRESS', 2, 'Mark as sent', 'onComplete'],
    ['IN_PROGRESS', 2, 'Release claim', 'onUnclaim'],
    ['IN_PROGRESS', 1, 'Confirm delivery', 'onFulfill'],
    ['IN_PROGRESS', 1, 'Reopen request', 'onUnclaim'],
    ['COMPLETED', 1, 'Confirm delivery', 'onFulfill'],
    ['COMPLETED', 1, 'Reopen request', 'onUnclaim'],
    ['COMPLETED', 2, 'Release', 'onUnclaim'],
  ])('retains %s role %s action %s', (status, id, label, handler) => {
    const handlers = card({ request: { ...request, status }, currentUser: { id } });
    fireEvent.click(screen.getByRole('button', { name: label, exact: true }));
    expect(handlers[handler]).toHaveBeenCalledExactlyOnceWith(request.id);
  });

  it('only makes confirming the main choice once the seller has sent it', () => {
    const { unmount } = render(<RequestCard request={{ ...request, status: 'IN_PROGRESS', claim_expires_at: new Date(Date.now() + 7.5 * 3600000).toISOString() }} currentUser={{ id: 1 }} />);
    expect(screen.getByRole('button', { name: 'Confirm delivery' })).toHaveClass('market-secondary');
    expect(screen.getByText(/^Not marked as sent yet/)).toBeVisible();
    expect(screen.getByText('7 hr left')).toBeVisible();
    unmount();
    render(<RequestCard request={{ ...request, status: 'COMPLETED' }} currentUser={{ id: 1 }} />);
    expect(screen.getByRole('button', { name: 'Confirm delivery' })).toHaveClass('exchange-primary');
    expect(screen.queryByText(/^Not marked as sent yet/)).toBeNull();
  });

  it('lets only the buyer post an old request again, with the same item', () => {
    const { unmount } = render(<MemoryRouter><RequestCard request={{ ...request, status: 'EXPIRED', server: 'EU' }} currentUser={{ id: 1 }} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Post again' })).toHaveAttribute('href', requestUrl({ item_name: request.item_name, trait_name: 'Divines', quality: 5 }, 'EU'));
    unmount();
    render(<MemoryRouter><RequestCard request={{ ...request, status: 'EXPIRED' }} currentUser={{ id: 2 }} /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Post again' })).toBeNull();
  });

  it('keeps signed-out claims and pending owner cancellation disabled', () => {
    const { unmount } = render(<RequestCard request={request} currentUser={null} />);
    expect(screen.getByRole('button', { name: 'Sign in to claim' })).toBeDisabled();
    unmount();
    card({ isCanceling: true });
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeDisabled();
  });

  it('keeps unit/total arithmetic, specs, icon cache path, and both clipboard commands', () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    card({ request: { ...request, quantity: 2 }, currentUser: { id: 3 } });
    expect(screen.getByText('140,000')).toHaveTextContent('140,000g');
    expect(screen.getByText('70,000').parentElement).toHaveTextContent('70,000g each');
    expect(screen.getByRole('heading', { name: '2 × Jade General’s Helm' })).toBeVisible();
    expect(screen.getByText('CP 160')).toBeVisible();
    expect(screen.getByText('Trait: Divines')).toBeVisible();
    expect(new URL(screen.getByRole('img').src).pathname).toBe('/api/icons/gear_breton_light_head_a.png');
    fireEvent.click(screen.getByRole('button', { name: 'Copy whisper' }));
    expect(writeText).toHaveBeenLastCalledWith('/w @Blake Hello! I can fulfill your crafting order for 2x Jade General’s Helm (140,000g C.O.D.).');
    fireEvent.click(screen.getByRole('button', { name: 'Copy C.O.D. note' }));
    expect(writeText).toHaveBeenLastCalledWith('2x Jade General’s Helm (Green Pact) - Requested on ESO Marketplace');
  });

  it('shows how far an order is, and leaves seller tools out for the buyer', () => {
    const { unmount } = render(<RequestCard request={{ ...request, status: 'COMPLETED' }} currentUser={{ id: 1 }} />);
    const steps = within(screen.getByRole('list', { name: 'Progress' })).getAllByRole('listitem');
    expect(steps.map(step => step.textContent)).toEqual(['Open', 'Claimed', 'Sent', 'Done']);
    expect(steps.map(step => step.className)).toEqual(['is-reached', 'is-reached', 'is-reached', '']);
    expect(steps[2]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByRole('button', { name: 'Copy whisper' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy C.O.D. note' })).toBeNull();
    unmount();
    card({ request: { ...request, status: 'EXPIRED' } });
    expect(screen.getByText('Expired')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Progress' })).toBeNull();
  });

  it('compares an open offer with the market, and asks for nothing once it is claimed', async () => {
    mocks.fetchItemMarket.mockClear().mockResolvedValue({ success: true, chosen: { game_item_id: 77, quality: 5, trait_id: 18, level: 50, typical_price: 65000 }, listings: [{ price: 61000 }] });
    const { unmount } = render(<MemoryRouter><RequestCard request={{ ...request, game_item_id: 77 }} currentUser={{ id: 1 }} /></MemoryRouter>);
    expect(await screen.findByText('61,000')).toBeVisible();
    expect(screen.getByText('65,000')).toBeVisible();
    expect(screen.getByRole('link', { name: 'See prices' })).toHaveAttribute('href', expect.stringContaining('/items/77?server=NA'));
    unmount();
    mocks.fetchItemMarket.mockClear();
    card({ request: { ...request, game_item_id: 77, status: 'IN_PROGRESS' } });
    expect(mocks.fetchItemMarket).not.toHaveBeenCalled();
  });

  it('retains claim expiry and terminal status without adding transactional actions', () => {
    card({ request: { ...request, status: 'IN_PROGRESS', claim_expires_at: '2000-01-01T00:00:00Z' }, currentUser: { id: 3 } });
    expect(screen.getByText('Expired')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Claim order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm delivery' })).not.toBeInTheDocument();
  });
});

describe('request workflow parity', () => {
  it('starts with open requests and sends every filter, sort and page to the server', async () => {
    mocks.fetchTradeRequests.mockResolvedValue({ requests: [request, { ...request, id: 2, item_name: 'Kuta', quantity: 1200 }], total: 60 });
    render(<MemoryRouter><RequestBoard /></MemoryRouter>);
    const row = (await screen.findByRole('link', { name: request.item_name })).closest('tr');
    expect(mocks.fetchTradeRequests.mock.lastCall[0]).toMatchObject({ status: 'OPEN', server: 'NA', limit: 25, offset: 0 });
    expect(row).toHaveTextContent('Legendary, Set: Green Pact, Trait: Divines, Style: Any Style, CP 160');
    expect(within(row).getAllByText('70,000')).toHaveLength(2);
    // One item shows its price once on a phone; more show the total for how many.
    expect(row).toHaveClass('is-single');
    const many = screen.getByRole('link', { name: 'Kuta' }).closest('tr');
    expect(many).not.toHaveClass('is-single');
    expect(many.querySelector('.cell-total')).toHaveAttribute('data-quantity', '1,200');
    expect(within(row).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More filters' }));
    for (const [label, value] of [['Type', 'CRAFTING'], ['Category', 'Apparel'], ['Status', 'IN_PROGRESS'], ['Sort', 'gold_desc']]) {
      fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
    }
    fireEvent.change(screen.getByRole('searchbox', { name: 'Item or set' }), { target: { value: '  Jade  ' } });
    await waitFor(() => expect(mocks.fetchTradeRequests).toHaveBeenLastCalledWith({ server: 'NA', limit: 25, offset: 0, request_type: 'CRAFTING', category: 'Apparel', status: 'IN_PROGRESS', sort: 'gold_desc', search: 'Jade' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0].offset).toBe(25));
    fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'EU' } });
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0]).toMatchObject({ server: 'EU', offset: 0 }));
    fireEvent.click(screen.getByRole('button', { name: /^Status: .*remove filter$/ }));
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0].status).toBe('OPEN'));
    expect(screen.getByRole('link', { name: 'My orders' })).toHaveAttribute('href', '/my-orders');
  });

  it('tells an empty server apart from filters that match nothing', async () => {
    render(<MemoryRouter><RequestBoard /></MemoryRouter>);
    expect(await screen.findByText('No open requests in North America')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: 'WTB' } });
    expect(await screen.findByText('No matching requests')).toBeVisible();
  });

  it('returns to the same row after viewing a request', async () => {
    mocks.fetchTradeRequests.mockResolvedValue({ requests: [request, { ...request, id: 2, item_name: 'Second item' }], total: 2 });
    mocks.fetchTradeRequest.mockResolvedValue(request);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<MemoryRouter initialEntries={['/requests?type=CRAFTING']}><Routes>
      <Route path="/requests" element={<RequestBoard />} /><Route path="/requests/:id" element={<RequestDetails />} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole('link', { name: 'Second item' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Back to requests' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Second item' })).toHaveFocus());
    expect(scrollTo).toHaveBeenCalled();
    expect(mocks.fetchTradeRequests.mock.lastCall[0].request_type).toBe('CRAFTING');
    scrollTo.mockRestore();
  });

  it('keeps My Orders ownership/status tabs and signed-out routes', async () => {
    mocks.fetchTradeRequests.mockImplementation(async ({ view, offset }) => {
      const row = view === "CLAIMED" ? { ...request, user_id: 3, claimed_by_user_id: 1, status: "IN_PROGRESS" } :
        view === "FULFILLED" ? { ...request, status: "FULFILLED" } : request;
      return { requests: [{ ...row, id: offset + 1 }], total: 24 };
    });
    const { unmount } = render(<MemoryRouter><MyOrders /></MemoryRouter>);
    await screen.findByRole('article');
    expect(mocks.fetchTradeRequests.mock.lastCall[0]).toMatchObject({ mine: true, view: 'ALL', offset: 0, limit: 12 });
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0].offset).toBe(12));
    fireEvent.click(screen.getByRole('button', { name: 'Posted' }));
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0]).toMatchObject({ view:'POSTED', offset: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Claimed' }));
    await screen.findByRole('button', { name: 'Mark as sent' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.fetchTradeRequests.mock.lastCall[0]).toMatchObject({ view: 'FULFILLED' }));
    await waitFor(() => expect(within(screen.getByRole('article')).getAllByText('Done').length).toBeGreaterThan(0));
    unmount();
    mocks.auth.user = null;
    render(<MemoryRouter><MyOrders /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  it('says what to do when there are no orders', async () => {
    mocks.fetchTradeRequests.mockResolvedValue({ requests: [], total: 0 });
    render(<MemoryRouter><MyOrders /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'New request' })).toHaveAttribute('href', '/requests/new?server=NA');
    fireEvent.click(screen.getByRole('button', { name: 'Claimed' }));
    expect(await screen.findByRole('link', { name: 'See what players want' })).toHaveAttribute('href', '/requests');
  });

  it.each([['orders', MyOrders], ['requests', RequestBoard]])('keeps %s on screen, unusable, while the next answer loads, and never another person’s', async (_, Page) => {
    let answer;
    mocks.fetchTradeRequests.mockResolvedValueOnce({ requests: [request], total: 1 }).mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    const page = () => <MemoryRouter><Page /></MemoryRouter>;
    const { container, rerender } = render(page());
    expect(container.querySelector('.placeholder-rows')).not.toBeNull();
    await screen.findByText(request.item_name);
    fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'EU' } });
    expect(screen.getByText(request.item_name)).toBeInTheDocument();
    expect(container.querySelector('.results')).toHaveAttribute('inert');
    await act(async () => answer({ requests: [], total: 0 }));
    expect(screen.queryByText(request.item_name)).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'NA' } });
    expect(screen.queryByText(/^No /)).toBeNull();
    await act(async () => answer({ requests: [request], total: 1 }));
    expect(screen.getByText(request.item_name)).toBeInTheDocument();
    mocks.auth.user = { id: 9 };
    rerender(page());
    expect(screen.queryByText(request.item_name)).toBeNull();
  });

  it('offers retry after an error and links read-only details without performing a transition', async () => {
    mocks.fetchTradeRequests.mockResolvedValueOnce({ error: 'Orders unavailable', requests: [], total: 0 })
      .mockResolvedValueOnce({ requests: [request], total: 1 });
    mocks.fetchTradeRequest.mockResolvedValue(request);
    render(<MemoryRouter initialEntries={['/requests']}><Routes>
      <Route path="/requests" element={<RequestBoard />} />
      <Route path="/requests/:id" element={<RequestDetails />} />
    </Routes></MemoryRouter>);
    await screen.findByRole('alert');
    expect(screen.queryByText(/^No /)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(await screen.findByRole('link', { name: request.item_name }));
    await screen.findByRole('heading', { name: 'Request details' });
    // The item's name is the page's heading once it is known.
    expect(await screen.findByRole('heading', { level: 1, name: request.item_name })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Request details' })).toBeNull();
    expect(mocks.fetchTradeRequest).toHaveBeenCalledWith('1');
    expect(mocks.claimTradeRequest).not.toHaveBeenCalled();
  });

  it('offers the other requests when one no longer exists, and another try when it only failed', async () => {
    const page = () => render(<MemoryRouter initialEntries={['/requests/9']}><Routes><Route path="/requests/:id" element={<RequestDetails />} /></Routes></MemoryRouter>);
    mocks.fetchTradeRequest.mockResolvedValueOnce({ error: 'Request not found.' }).mockResolvedValueOnce({ error: 'Check your connection and try again.' });
    const first = page();
    expect(await screen.findByRole('heading', { level: 1, name: 'No such request' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'See all requests' })).toHaveAttribute('href', '/requests');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    first.unmount();
    page();
    expect(await screen.findByRole('heading', { level: 1, name: 'Couldn’t open this request' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  const openEditor = (path = '/requests/new?server=EU') => render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/requests/new" element={<RequestEditor />} /><Route path="/requests/31" element={<p>Posted</p>} /></Routes></MemoryRouter>);
  const find = async (words, name) => {
    fireEvent.change(screen.getByRole('searchbox', { name: 'Item' }), { target: { value: words } });
    fireEvent.click(await screen.findByRole('button', { name }));
  };
  const set = (role, name, value) => fireEvent.change(screen.getByRole(role, { name }), { target: { value } });

  it('asks for materials by quantity, shows what they cost now and posts the exact request', async () => {
    const selected = { game_item_id: 1, name: 'Tide-Born Feathers', category: 'Materials', subcategory: 'Style Material', rarity: 3, icon_url: 'styleitemicon_u46_solsticeargonians.png' };
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [selected] }) });
    mocks.fetchItemMarket.mockResolvedValue({ success: true, chosen: { game_item_id: 1, quality: 3, trait_id: 0, level: 1, typical_price: 2400 }, listings: [{ price: 1900 }] });
    openEditor();
    await find('tide', /Tide-Born Feathers/);
    expect(screen.getByRole('textbox', { name: 'Quantity' })).toHaveValue('8');
    expect((await screen.findByText(/Cheapest now/)).textContent).toMatch(/1,900g.*Usually 2,400g/);
    set('textbox', 'Gold offer per item', '2100');
    expect(within(screen.getByRole('complementary', { name: 'Your request' })).getByText('16,800')).toBeVisible();
    set('textbox', 'Note (optional)', '  C.O.D. please  ');
    fireEvent.click(screen.getByRole('button', { name: 'Post request' }));
    expect(await screen.findByText('Posted')).toBeVisible();
    expect(mocks.createTradeRequest).toHaveBeenCalledExactlyOnceWith({ request_type: 'WTB', server: 'EU', buyer_display_handle: '@Blake', game_item_id: 1, item_name: selected.name, category: 'Materials',
      subcategory: 'Style Material', quantity: 8, quality: 3, trait_name: null, style_name: null, set_name: null, level_req: 50, cp_req: 160, offered_gold_price: 2100, delivery_notes: 'C.O.D. please' });
  });

  it('keeps a half-written request while the same person signs in again', async () => {
    const buyer = mocks.auth.user;
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [{ game_item_id: 1, name: 'Kuta', category: 'Materials', rarity: 5 }] }) });
    const page = () => <MemoryRouter initialEntries={['/requests/new?server=EU']}><Routes><Route path="/requests/new" element={<RequestEditor />} /></Routes></MemoryRouter>;
    const write = async () => {
      mocks.auth.user = buyer;
      const { rerender, unmount } = render(page());
      await find('kuta', /Kuta/);
      set('textbox', 'Gold offer per item', '1500');
      set('textbox', 'Note (optional)', 'Evenings');
      mocks.auth.user = null;
      rerender(page());
      expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible();
      unmount();
    };
    await write();
    mocks.auth.user = buyer;
    const back = render(page());
    expect(screen.getByText('Kuta', { selector: '.order-item > div > b' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Gold offer per item' })).toHaveValue('1500');
    expect(screen.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Evenings');
    back.unmount();

    await write();
    mocks.auth.user = { ...buyer, id: buyer.id + 1 };
    render(page());
    expect(screen.getByRole('textbox', { name: 'Gold offer per item' })).toHaveValue('');
    expect(screen.getByRole('searchbox', { name: 'Item' })).toHaveValue('');
    mocks.auth.user = buyer;
  });

  it('lists a piece of gear once, sends the item with the chosen trait and keeps the level', async () => {
    const dagger = (game_item_id, trait_id) => ({ game_item_id, name: 'Deadly Dagger', category: 'Weapons', subcategory: 'Dagger', item_type: 'Weapon', rarity: 5, metadata: { trait_id, set: { name: 'Deadly Strike' } } });
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [dagger(10, 4), dagger(11, 3), dagger(12, 7)] }) });
    openEditor();
    await find('deadly', /Deadly Dagger/);
    expect(screen.queryByRole('combobox', { name: 'Crafted set' })).toBeNull();
    set('combobox', 'Trait', 'Sharpened');
    set('combobox', 'Level', 'CP150');
    set('textbox', 'Gold offer per item', '5000');
    fireEvent.click(screen.getByRole('button', { name: 'Post request' }));
    await waitFor(() => expect(mocks.createTradeRequest.mock.lastCall[0]).toMatchObject({ request_type: 'WTB', game_item_id: 12, trait_name: 'Sharpened', set_name: 'Deadly Strike', quantity: 1, quality: 4, level_req: 50, cp_req: 150 }));
  });

  it('asks for a crafter only when the piece has to be made, and warns about sets that can’t be traded', async () => {
    const piece = (game_item_id, name, set_name) => ({ game_item_id, name, set_name, category: 'Weapons', subcategory: 'Dagger', rarity: 4, metadata: {} });
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [piece(1, 'Blood Dagger', 'Blood Moon'), piece(2, 'Iron Dagger', '')] }) });
    mocks.fetchSets.mockResolvedValue({ success: true, sets: [{ name: 'Blood Moon' }, { name: 'Blood Moon Scion' }] });
    openEditor();
    const order = screen.getByRole('complementary', { name: 'Your request' });
    await find('dagger', /Blood Dagger/);
    expect(within(order).getByText('Buying')).toBeVisible();
    expect(await screen.findByText(/^Most pieces of Blood Moon can’t be traded/)).toBeVisible();
    set('combobox', 'Style', 'Glass');
    expect(within(order).getByText('Crafting')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Change item' }));
    expect(screen.queryByText(/can’t be traded/)).toBeNull();
    await find('dagger', /Iron Dagger/);
    expect(within(order).getByText('Crafting')).toBeVisible();
    expect(screen.queryByText(/can’t be traded/)).toBeNull();
  });

  it('opens with the item, trait, quality and server a link asked for', async () => {
    const dagger = (game_item_id, trait_id, name = 'Deadly Dagger') => ({ game_item_id, name, category: 'Weapons', subcategory: 'Dagger', item_type: 'Weapon', rarity: 5, metadata: { trait_id, set: { name: 'Deadly Strike' } } });
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [dagger(10, 4), dagger(12, 7), dagger(20, 7, 'Deadly Dagger Pattern')] }) });
    openEditor(requestUrl({ item_name: 'Deadly Dagger', trait_name: 'Sharpened', quality: 5 }, 'EU'));
    expect(await screen.findByRole('combobox', { name: 'Trait' })).toHaveDisplayValue('Sharpened');
    expect(screen.getByRole('combobox', { name: 'Quality' })).toHaveDisplayValue('Legendary');
    expect(screen.getByRole('combobox', { name: 'Server' })).toHaveDisplayValue('Europe');
    // Another item can still be chosen.
    fireEvent.click(screen.getByRole('button', { name: 'Change item' }));
    expect(screen.getByRole('searchbox', { name: 'Item' })).toHaveValue('');
  });

  it('only types the name in when a link’s item isn’t certain', async () => {
    const shield = (game_item_id, name) => ({ game_item_id, name, category: 'Weapons', subcategory: 'Shield', rarity: 4, metadata: {} });
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [shield(1, 'Deadly Shield of Oak'), shield(2, 'Deadly Shield of Ash')] }) });
    openEditor('/requests/new?item=Deadly+Shield&trait=Nonsense&quality=99');
    expect(screen.getByRole('searchbox', { name: 'Item' })).toHaveValue('Deadly Shield');
    fireEvent.click(await screen.findByRole('button', { name: /Oak/ }));
    expect(screen.getByRole('combobox', { name: 'Quality' })).toHaveDisplayValue('Epic');
    expect([...screen.getByRole('combobox', { name: 'Trait' }).options].map(option => option.value)).toEqual(expect.arrayContaining(['Sturdy', 'Divines']));
  });

  it('goes to the first match with Enter, so an item can be chosen from the keyboard', async () => {
    const user = userEvent.setup();
    mocks.apiFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [{ game_item_id: 10, name: 'Dreugh Wax', category: 'Materials', rarity: 5, metadata: {} }] }) });
    openEditor();
    await user.type(screen.getByRole('searchbox', { name: 'Item' }), 'dreugh');
    const match = await screen.findByRole('button', { name: /Dreugh Wax/ });
    await user.keyboard('{Enter}');
    expect(match).toHaveFocus();
    expect(screen.queryByText('Choose an item.')).toBeNull();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('textbox', { name: 'Quantity' })).toBeVisible();
  });

  it('says what is missing beside each field, and asks signed-out visitors to sign in', async () => {
    mocks.createTradeRequest.mockClear();
    const first = openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Post request' }));
    const search = screen.getByRole('searchbox', { name: 'Item' });
    expect(search).toHaveFocus();
    expect(search).toHaveAccessibleDescription('Choose an item.');
    set('textbox', /Gold offer per item/, '1.5');
    fireEvent.click(screen.getByRole('button', { name: 'Post request' }));
    expect(screen.getByRole('textbox', { name: /Gold offer per item/ })).toHaveAccessibleDescription('Enter an offer in whole gold, above 0.');
    expect(mocks.createTradeRequest).not.toHaveBeenCalled();
    first.unmount();
    mocks.auth.user = null;
    openEditor();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });
});
