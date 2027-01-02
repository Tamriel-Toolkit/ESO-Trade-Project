import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BuildExplorer } from '../pages/BuildExplorer';
import BuildPage from '../pages/BuildPage';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 1, role: 'user' } },
  fetchBuilds: vi.fn(), fetchBuildCosts: vi.fn(), deleteCustomBuild: vi.fn(), createCustomBuild: vi.fn(),
  fetchSets: vi.fn(), resolveSetItem: vi.fn(), fetchBuildById: vi.fn(),
  fetchBuildGearDiff: vi.fn(), fetchBuildDeals: vi.fn(), fetchCharacters: vi.fn(), deleteBuild: vi.fn(),
}));
vi.mock('../api/api', () => mocks);
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ serverLocation: 'NA' }) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../components/ui/navbar', () => ({ default: () => <nav aria-label="Main navigation" /> }));

// Existing authored build/item identities; isolated API contract responses only.
const item = { slot_id: 9, slot_name: 'Ring 1', item_name: 'Deadly Ring', set_name: 'Deadly Strike', item_type: 'Ring', trait_name: 'Bloodthirsty', quality: 4, item_icon: 'gear_breton_ring_a.png', is_tradeable: 1 };
const build = { id: 1, user_id: 1, title: 'Arcanist Fatecarver Beam DPS', author: null, class: 'Arcanist', role: 'Stamina DPS', is_curated: 1, items: [item], sets: [{ name: 'Deadly Strike', count: 1 }] };

beforeEach(() => {
  mocks.fetchBuildCosts.mockReset().mockResolvedValue({ success: false });
  mocks.auth.user = { id: 1, role: 'user' };
  mocks.fetchBuilds.mockResolvedValue({ success: true, builds: [], total: 0 });
  mocks.fetchSets.mockResolvedValue({ success: true, sets: [{ name: "Order's Wrath", category: 'Crafted / Overland', source: 'High Isle', is_tradeable: 1, allowed_weights: ['Light', 'Medium', 'Heavy'], bonuses: [] }] });
  mocks.resolveSetItem.mockResolvedValue({ success: true, item_name: "Order's Wrath Hat", item_icon: 'gear_breton_light_head_d.png', effective_weight: 'Light', game_item_id: 1 });
  mocks.createCustomBuild.mockResolvedValue({ success: true, build_id: 8 });
  mocks.fetchBuildById.mockResolvedValue({ success: true, build });
  mocks.fetchCharacters.mockResolvedValue({ characters: [{ id: 1, name: 'Summonerofthedead', class: 'Necromancer', level: 50 }] });
  mocks.fetchBuildGearDiff.mockResolvedValue({ success: true, completion_rate: 0, matched_count: 0, total_slots: 1, trait_mismatch_count: 0, missing_count: 1, slot_diffs: [{ slot_id: 9, slot_name: 'Ring 1', target_item: item, status: 'missing' }] });
  mocks.fetchBuildDeals.mockResolvedValue({ success: true, total_estimated_gold: 0, deals_by_slot: [] });
  localStorage.clear();
});

// A paragraph by its whole text, also when part of it is a link.
const line = text => (_, node) => node.tagName === 'P' && node.textContent === text;
describe('build presentation and workflow parity', () => {
  it('keeps build search explicit and the signed-out creation destination', async () => {
    mocks.auth.user = null;
    render(<MemoryRouter><BuildExplorer /></MemoryRouter>);
    await screen.findByText('No builds yet');
    expect(mocks.fetchBuilds).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Name, set or author' }), { target: { value: '  Arcanist  ' } });
    expect(mocks.fetchBuilds).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await waitFor(() => expect(mocks.fetchBuilds).toHaveBeenLastCalledWith({ search: 'Arcanist', sort: 'newest', limit: 25, offset: 0 }));
    expect(await screen.findByText('No matching builds')).toBeVisible();
    expect(screen.getByRole('link', { name: 'New build' })).toHaveAttribute('href', '/builds/new');
  });

  it('picks a class by its emblem, always with its name, and starts again at page 1', async () => {
    mocks.fetchBuilds.mockResolvedValue({ success: true, total: 60, builds: [{ ...build, tradeable_items: 4, bop_items: 9 }] });
    render(<MemoryRouter initialEntries={['/builds?page=2&role=Tank']}><BuildExplorer /></MemoryRouter>);
    await screen.findByRole('link', { name: build.title });
    const classes = within(screen.getByRole('group', { name: 'Class' }));
    expect(classes.getAllByRole('button').map(button => [button.textContent, Boolean(button.querySelector('svg path'))])).toEqual([
      ['Any class', false], ...['Arcanist', 'Dragonknight', 'Necromancer', 'Nightblade', 'Sorcerer', 'Templar', 'Warden'].map(name => [name, true])]);
    expect(classes.getByRole('button', { pressed: true })).toHaveTextContent('Any class');
    fireEvent.click(classes.getByRole('button', { name: 'Warden' }));
    await waitFor(() => expect(mocks.fetchBuilds.mock.lastCall[0]).toMatchObject({ class: 'Warden', role: 'Tank', offset: 0 }));
    expect(classes.getByRole('button', { pressed: true })).toHaveTextContent('Warden');
    fireEvent.click(classes.getByRole('button', { name: 'Any class' }));
    await waitFor(() => expect(mocks.fetchBuilds.mock.lastCall[0].class).toBeUndefined());
  });

  it('lists builds as rows, pages through them and restarts at page 1 when a filter changes', async () => {
    mocks.fetchBuilds.mockResolvedValue({ success: true, total: 60, builds: [{ ...build, sets: ['Deadly Strike'], tradeable_items: 4, bop_items: 9 }] });
    render(<MemoryRouter initialEntries={['/builds?page=2']}><BuildExplorer /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: build.title });
    expect(link).toHaveAttribute('href', '/builds/1');
    expect(link.closest('tr')).toHaveTextContent('Deadly Strike4 of 13 can be boughtExample');
    expect(screen.getByRole('status')).toHaveTextContent('60 builds');
    expect(mocks.fetchBuilds.mock.lastCall[0].offset).toBe(25);
    fireEvent.change(screen.getByRole('combobox', { name: 'From' }), { target: { value: 'players' } });
    await waitFor(() => expect(mocks.fetchBuilds.mock.lastCall[0]).toMatchObject({ is_curated: 0, offset: 0 }));
    fireEvent.click(await screen.findByRole('button', { name: /^From: .*remove filter$/ }));
    await waitFor(() => expect(mocks.fetchBuilds.mock.lastCall[0].is_curated).toBeUndefined());
  });

  it('shows a failed load as an error, not as an empty list', async () => {
    mocks.fetchBuilds.mockResolvedValueOnce({ success: false, builds: [] });
    render(<MemoryRouter><BuildExplorer /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load builds');
    expect(screen.queryByText('No builds yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No builds yet')).toBeVisible();
  });

});

describe('build page', () => {
  const offer = changes => ({ id: 1, item_name: 'Ring of Deadly Strike', price: 900, quantity: 1, active_stacks: 1, seen_at: Date.now() / 1000, guild_name: 'Shop Guild', location: 'Vivec City', quality: 4, trait_name: 'Bloodthirsty', trait_matches: true, ...changes });
  const needed = (changes, ...listings) => ({ slot_id: 9, slot_name: 'Ring 1', item_name: 'Deadly Ring', set_name: 'Deadly Strike', is_tradeable: 1, wanted_trait: 'Bloodthirsty', status: 'missing', listings, ...changes });
  const deals = (...slots) => mocks.fetchBuildDeals.mockResolvedValue({ success: true, deals_by_slot: slots });
  const open = (path = '/builds/1') => render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/builds/:buildId" element={<BuildPage />} /><Route path="/builds" element={<p>Build list</p>} /></Routes></MemoryRouter>);

  it('shows every piece and its details, and credits nobody for an example', async () => {
    open();
    expect(await screen.findByRole('heading', { name: build.title, level: 1 })).toBeVisible();
    expect(screen.getByText('Arcanist, Stamina DPS, Example build')).toBeVisible();
    const gear = within(screen.getByRole('region', { name: 'Gear' }));
    expect(gear.getByText('Deadly Ring')).toBeVisible();
    expect(gear.getByText('Deadly Strike, Bloodthirsty')).toBeVisible();
    await userEvent.click(gear.getByText('Deadly Ring'));
    expect(Object.fromEntries(new URL(gear.getByRole('link', { name: 'See all listings' }).href).searchParams))
      .toEqual({ server: 'NA', platform: 'PC', set: 'Deadly Strike', slot: 'ring', trait: 'Bloodthirsty', category: 'Jewelry', subcategory: 'Ring' });
    expect(screen.queryByRole('button', { name: 'Delete build' })).not.toBeInTheDocument();
  });

  it('lists the glyphs for pieces still to get, without the ones left out', async () => {
    mocks.fetchBuildDeals.mockResolvedValue({ success: true, deals_by_slot: [needed({}, offer()), needed({ slot_id: 10, slot_name: 'Ring 2' }, offer({ id: 2 }))],
      glyphs: [{ name: 'Glyph of Magicka Recovery', slots: [9, 10], offer: { game_item_id: 44, price: 700, location: 'Mournhold', guild_name: 'Glyph Guild' } }] });
    open();
    const list = (await screen.findByRole('heading', { name: 'Glyphs to add' })).closest('section');
    expect(list.querySelector('li')).toHaveTextContent('Glyph of Magicka RecoveryRing 1, Ring 2Mournhold, Glyph Guildfrom 700g each');
    fireEvent.focus(screen.getByRole('button', { name: /^Leave out .*Ring 1/ })); // Shows where it goes.
    expect([...document.querySelectorAll('.is-picked small')].map(name => name.textContent)[0]).toBe('Ring 1');
    expect(document.querySelectorAll('.is-picked')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /^Leave out .*Ring 2/ }));
    expect(list.querySelector('li')).toHaveTextContent('Glyph of Magicka RecoveryRing 1Mournhold, Glyph Guildfrom 700g');
    await userEvent.click(screen.getByRole('button', { name: /^Leave out .*Ring 1/ }));
    expect(list).not.toBeInTheDocument();
  });

  it('says once when a trader was seen, unless its pieces differ', async () => {
    const day = days => Date.now() / 1000 - days * 86400;
    deals(needed({}, offer()), needed({ slot_id: 10, slot_name: 'Ring 2' }, offer({ id: 2 })),
      needed({ slot_id: 11, slot_name: 'Necklace' }, offer({ id: 3, guild_name: 'Mixed Guild', location: 'Alinor' })),
      needed({ slot_id: 12, slot_name: 'Head' }, offer({ id: 4, guild_name: 'Mixed Guild', location: 'Alinor', seen_at: day(1) })));
    open();
    expect(await screen.findByText(line('Shop Guild, seen today'))).toBeVisible();
    expect(screen.getByRole('link', { name: 'Shop Guild' })).toHaveAttribute('href', '/marketplace?server=NA&guild=Shop+Guild');
    expect(screen.getByText('Ring 2, Bloodthirsty')).toBeVisible();
    expect(screen.getByText('Mixed Guild')).toBeVisible();
    expect(screen.getByText('Necklace, Bloodthirsty, seen today')).toBeVisible();
    expect(screen.getByText('Head, Bloodthirsty, seen yesterday')).toBeVisible();
  });

  it('starts with a character of the build’s class and follows the choices', async () => {
    mocks.fetchCharacters.mockResolvedValue({ characters: [{ id: 1, name: 'Summonerofthedead', class: 'Necromancer' }, { id: 2, name: 'Beam Mage', class: 'Arcanist' }] });
    open();
    expect(await screen.findByText('Beam Mage wears 0 of 1 pieces')).toBeVisible();
    expect(mocks.fetchBuildGearDiff).toHaveBeenLastCalledWith('1', 2, 'NA');
    fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'EU' } });
    await waitFor(() => expect(mocks.fetchBuildDeals).toHaveBeenLastCalledWith('1', { server: 'EU', characterId: 2 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'For' }), { target: { value: 'none' } });
    await waitFor(() => expect(mocks.fetchBuildDeals).toHaveBeenLastCalledWith('1', { server: 'EU', characterId: undefined }));
    expect(screen.queryByText(/wears/)).not.toBeInTheDocument();
  });

  it('comes back to the character used last time when none has the build’s class', async () => {
    mocks.fetchCharacters.mockResolvedValue({ characters: [{ id: 1, name: 'First', class: 'Templar' }, { id: 2, name: 'Second', class: 'Warden' }] });
    const view = open('/builds/1?character=2');
    expect(await screen.findByText(/Second wears/)).toBeVisible();
    view.unmount();
    open();
    expect(await screen.findByText(/Second wears/)).toBeVisible();
  });

  it('says when characters can’t be loaded, instead of asking to add them', async () => {
    mocks.fetchCharacters.mockResolvedValueOnce({ error: 'Too many requests.' });
    open();
    expect(await screen.findByText(/Couldn’t load your characters/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Add your characters' })).not.toBeInTheDocument();
    mocks.fetchCharacters.mockResolvedValue({ success: true, characters: [{ id: 1, name: 'First', class: 'Necromancer' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/First wears/)).toBeVisible();
  });

  it('works signed out without asking for characters', async () => {
    mocks.auth.user = null;
    mocks.fetchCharacters.mockClear();
    deals(needed({}, offer()));
    open();
    const list = within(await screen.findByRole('region', { name: 'Shopping list' }));
    expect(await list.findByText('Vivec City')).toBeVisible();
    expect(list.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(mocks.fetchCharacters).not.toHaveBeenCalled();
  });

  it('ticks pieces off, keeps them for this person only and lowers what is left to pay', async () => {
    deals(needed({}, offer()), needed({ slot_id: 0, slot_name: 'Head' }, offer({ id: 2, item_name: 'Deadly Hat', price: 100, trait_name: 'Arcane', trait_matches: false })),
      needed({ slot_id: 3, slot_name: 'Shoulders', item_name: 'Deadly Arms' }), needed({ slot_id: 2, slot_name: 'Chest', item_name: 'Trial Robe', is_tradeable: 0, source_location: 'Trial - Cloudrest' }));
    const view = open();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Bought Ring of Deadly Strike, Ring 1' }));
    await waitFor(() => expect(screen.getByText('Left to pay').nextSibling).toHaveTextContent(/^100g$/));
    expect(screen.getByText('Arcane instead of Bloodthirsty')).toBeVisible();
    expect(screen.getByText(line('Shop Guild, seen today'))).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bought Deadly Hat, Head' }));
    expect(screen.getByText(line('Shop Guild, all bought'))).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Gear' })).getByText('Deadly Ring').closest('summary')).toHaveTextContent('Bought');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Bought Deadly Hat, Head' }));
    expect(screen.getByText('1 piece has a different trait because nobody sells the right one.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Deadly Arms' })).toHaveAttribute('href', expect.stringContaining('/marketplace?'));
    expect(screen.getByText('Trial - Cloudrest')).toBeVisible();
    view.unmount();
    const again = open();
    expect(await screen.findByRole('checkbox', { name: /Ring 1/ })).toBeChecked();
    again.unmount();
    mocks.auth.user = { id: 2, role: 'user' };
    open();
    expect(await screen.findByRole('checkbox', { name: /Ring 1/ })).not.toBeChecked();
  });

  it('leaves a piece out of the plan and the total, remembers it, and puts it back', async () => {
    deals(needed({}, offer()), needed({ slot_id: 0, slot_name: 'Head', item_name: 'Deadly Hat' }, offer({ id: 2, item_name: 'Deadly Hat', price: 100 })));
    const view = open();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave out Ring of Deadly Strike, Ring 1' }));
    expect(screen.queryByRole('checkbox', { name: /Ring 1/ })).toBeNull();
    await waitFor(() => expect(screen.getByText('Total').nextSibling).toHaveTextContent(/^100g$/));
    view.unmount();
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave out Deadly Hat, Head' }));
    expect(screen.queryByText(/None of the missing pieces/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy list' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Put back Deadly Ring, Ring 1' }));
    expect(screen.getByRole('checkbox', { name: /Ring 1/ })).not.toBeChecked();
    await waitFor(() => expect(screen.getByText('Total').nextSibling).toHaveTextContent(/^900g$/));
  });

  it('says which pieces are worn with another trait, until they are left out', async () => {
    deals(needed({ status: 'trait_mismatch' }, offer()), needed({ slot_id: 2, slot_name: 'Chest', item_name: 'Trial Robe', is_tradeable: 0, source_location: 'Trial - Cloudrest', status: 'trait_mismatch' }), needed({ slot_id: 0, slot_name: 'Head', item_name: 'Deadly Hat' }));
    open();
    expect(await screen.findByText(/^Already worn with another trait: Ring 1, Chest\. A Transmute Station/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Leave out/ }));
    expect(screen.getByText(/^Already worn with another trait: Chest\./)).toBeVisible();
  });

  it('says whether the character knows the trait a worn piece needs', async () => {
    deals(needed({ status: 'trait_mismatch', knows_trait: true }, offer()), needed({ slot_id: 2, slot_name: 'Chest', is_tradeable: 0, source_location: 'Trial', status: 'trait_mismatch', knows_trait: false }));
    open();
    expect(await screen.findByText(/^Already worn with another trait: Ring 1\. This character knows/)).toBeVisible();
    expect(screen.getByText(/^Already worn with another trait: Chest\. To change it/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'research the trait' })).toHaveAttribute('href', expect.stringMatching(/^\/traits\?character=/));
    expect(screen.queryByText(/if the character knows/)).toBeNull();
  });

  it('says that a character below level 50 only sees gear it can wear', async () => {
    mocks.fetchCharacters.mockResolvedValue({ characters: [{ id: 1, name: 'Newcomer', class: 'Arcanist', level: 30 }] });
    deals();
    open();
    expect(await screen.findByText('Only gear Newcomer can wear at level 30 is listed.')).toBeVisible();
  });

  it('says the level of a worn piece that has to be replaced', async () => {
    mocks.fetchBuildById.mockResolvedValue({ success: true, build: { ...build, items: [item] } });
    mocks.fetchBuildGearDiff.mockResolvedValue({ success: true, slot_diffs: [{ slot_id: 9, slot_name: 'Ring 1', status: 'missing', equipped_item: { item_name: 'Small Ring', trait_name: 'Infused', outgrown: 42 } }], glyphs: [], materials: [] });
    deals();
    open();
    expect(await screen.findByText('Small Ring, Infused, level 42')).toBeInTheDocument();
  });

  it('follows the list one trader at a time, and finds another offer for what isn’t there', async () => {
    const release = vi.fn(async () => {}), request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    deals(needed({}, offer(), offer({ id: 2, price: 1200, guild_name: 'Other Guild', location: 'Alinor' })), needed({ slot_id: 11, slot_name: 'Necklace' }, offer({ id: 3, item_name: 'Necklace of Deadly Strike', price: 5000, guild_name: 'Third Guild', location: 'Mournhold' })));
    const { unmount } = open();
    await userEvent.click(await screen.findByRole('button', { name: 'Go trader by trader' }));
    const trip = within(screen.getByRole('dialog', { name: 'Shopping, one trader at a time' }));
    expect(request).toHaveBeenCalledWith('screen');
    expect(trip.getByText('Trader 1 of 2')).toBeVisible();
    expect(trip.getByRole('heading', { name: 'Mournhold' })).toBeVisible();
    await userEvent.click(trip.getByRole('checkbox', { name: 'Bought Necklace of Deadly Strike, Necklace' }));
    expect(trip.getByText('All bought here')).toBeVisible();
    await userEvent.click(trip.getByRole('button', { name: 'Next trader' }));
    const missing = { name: 'Ring of Deadly Strike, Ring 1, is not there' };
    await userEvent.click(trip.getByRole('button', missing));
    expect(trip.getByRole('status')).toHaveTextContent('Ring of Deadly Strike: next one in Alinor for 1,200g.');
    expect(trip.getByRole('heading', { name: 'Alinor' })).toBeVisible();
    await userEvent.click(trip.getByRole('button', { name: 'Put back' }));
    expect(trip.getByRole('heading', { name: 'Vivec City' })).toBeVisible();
    await userEvent.click(trip.getByRole('button', missing));
    await userEvent.click(trip.getByRole('button', missing));
    expect(trip.getByRole('status')).toHaveTextContent('Ring of Deadly Strike: nobody else sells it.');
    await userEvent.click(trip.getByRole('button', { name: 'Close' }));
    expect(release).toHaveBeenCalledOnce();
    unmount();
    open();
    expect(await screen.findByText(/A listing you didn’t find is left out: Ring 1/)).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Gear' })).queryByText(/^from/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Put back' }));
    expect(screen.getByRole('heading', { name: 'Vivec City' })).toBeVisible();
    delete navigator.wakeLock;
  });

  it('keeps what was paid for a piece when the trip is planned another way', async () => {
    deals(needed({}, offer(), offer({ id: 2, price: 1200, guild_name: 'Other Guild', location: 'Alinor' })), needed({ slot_id: 11, slot_name: 'Necklace' }, offer({ id: 3, item_name: 'Necklace', price: 5000, guild_name: 'Other Guild', location: 'Alinor' })));
    const { unmount } = open();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Bought Ring of Deadly Strike, Ring 1' }));
    const paid = () => screen.getByText('Bought', { selector: 'dt' }).nextElementSibling;
    expect(paid()).toHaveTextContent('900');
    unmount();
    open();
    await screen.findByRole('checkbox', { name: 'Bought Ring of Deadly Strike, Ring 1' });
    expect(paid()).toHaveTextContent('900');
    // The one trader who has both is no shorter trip once the ring is bought elsewhere.
    expect(screen.queryByRole('button', { name: /Fewest stops/ })).toBeNull();
  });

  it('says where the next one is when it costs more than the gold left', async () => {
    deals(needed({}, offer(), offer({ id: 2, price: 1200, guild_name: 'Other Guild', location: 'Alinor' })), needed({ slot_id: 11, slot_name: 'Necklace' }, offer({ id: 3, item_name: 'Necklace', price: 50 })));
    open();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Gold to spend' }), '1000');
    await new Promise(resolve => setTimeout(resolve, 450)); // The limit waits until the typing stops.
    await userEvent.click(screen.getByRole('button', { name: 'Go trader by trader' }));
    const trip = within(screen.getByRole('dialog'));
    await userEvent.click(trip.getByRole('button', { name: 'Ring of Deadly Strike, Ring 1, is not there' }));
    expect(trip.getByRole('status')).toHaveTextContent('next one in Alinor for 1,200g');
  });

  it('keeps the order of the traders during a trip', async () => {
    const at = (id, guild_name) => offer({ id, item_name: `Ring ${id}`, guild_name, location: `City ${guild_name}` });
    const ring = (slot_id, listing) => needed({ slot_id, slot_name: `Slot ${slot_id}` }, listing);
    deals(ring(1, at(1, 'A')), ring(2, at(2, 'A')), ring(3, at(3, 'A')), ring(4, at(4, 'B')), ring(5, at(5, 'B')));
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Go trader by trader' }));
    const trip = within(screen.getByRole('dialog'));
    for (const id of [1, 2]) await userEvent.click(trip.getByRole('button', { name: `Ring ${id}, Slot ${id}, is not there` }));
    expect(trip.getByRole('heading', { name: 'City A' })).toBeVisible();
    expect(trip.getByText('Trader 1 of 2')).toBeVisible();
  });

  it('says when a guild may have another trader since its listing was seen', async () => {
    const listing = (id, location, days) => ({ id, game_item_id: id, item_name: `Ring ${id}`, price: 100, quality: 4, guild_name: `Guild ${id}`, location, trait_matches: true, active_stacks: 1, seen_at: Date.now() / 1000 - days * 86400 });
    deals({ slot_id: 9, slot_name: 'Ring 1', item_name: 'Old', is_tradeable: 1, status: 'missing', listings: [listing(1, 'Mournhold', 8)] },
      { slot_id: 11, slot_name: 'Ring 2', item_name: 'New', is_tradeable: 1, status: 'missing', listings: [listing(2, 'Alinor', 0)] });
    open();
    expect(await screen.findByText(line('Guild 1, seen 8 days ago, may have moved since'))).toBeVisible();
    expect(screen.getByText('Guild 2').parentElement).not.toHaveTextContent('moved');
    expect(screen.getByText(/Guilds can have another trader every Tuesday/)).toBeVisible();
  });

  it('puts what does not fit in the gold to spend under Later', async () => {
    const ring = (slot_id, id, price) => ({ slot_id, slot_name: `Ring ${id}`, item_name: `Ring ${id}`, is_tradeable: 1, status: 'missing', listings: [{ id, game_item_id: id, item_name: `Band ${id}`, price, quality: 4, guild_name: 'G', location: 'Mournhold', trait_matches: true, active_stacks: 1 }] });
    deals(ring(9, 1, 300), ring(11, 2, 100));
    open();
    await userEvent.type(await screen.findByLabelText('Gold to spend'), '250');
    const later = (await screen.findByRole('heading', { name: 'Later' })).closest('section');
    expect(later).toHaveTextContent('With 150g more you can buy these too.');
    expect(within(later).getByText('Band 1')).toBeVisible();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    await userEvent.clear(screen.getByLabelText('Gold to spend'));
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    await userEvent.type(screen.getByLabelText('Gold to spend'), '5');
    expect(await screen.findByText('Nothing on this list costs that little.')).toBeVisible();
  });

  it('names the materials that raise a listing to the quality the build wants', async () => {
    const listing = { id: 1, game_item_id: 5, item_name: 'Deadly Ring', price: 100, quality: 4, guild_name: 'G', location: 'Mournhold', trait_matches: true, active_stacks: 1 };
    mocks.fetchBuildDeals.mockResolvedValue({ success: true, deals_by_slot: [{ slot_id: 9, slot_name: 'Ring 1', item_name: 'Deadly Ring', is_tradeable: 1, status: 'missing', listings: [listing] }],
      materials: [{ name: 'Zircon Plating', quality: 4, slots: [9], offer: null }, { name: 'Chromium Plating', quality: 5, slots: [9], offer: null }] });
    open();
    const list = (await screen.findByRole('heading', { name: 'Materials to raise quality' })).closest('section');
    expect([...list.querySelectorAll('li')].map(row => row.textContent)).toEqual(['Chromium PlatingRing 1Not listed']);
  });

  it('says when a weapon is on the other bar', async () => {
    mocks.fetchBuildById.mockResolvedValue({ success: true, build: { ...build, items: [item] } });
    mocks.fetchBuildGearDiff.mockResolvedValue({ success: true, slot_diffs: [{ slot_id: 9, slot_name: 'Front bar', status: 'matched', other_bar: true, equipped_item: { item_name: 'Deadly Ring' } }], glyphs: [], materials: [] });
    deals();
    open();
    expect(await screen.findByText('Worn, other bar')).toBeVisible();
  });

  it('says which worn pieces need another enchantment, and what the glyph costs', async () => {
    mocks.fetchBuildById.mockResolvedValue({ success: true, build: { ...build, items: [item] } });
    mocks.fetchBuildGearDiff.mockResolvedValue({ success: true, slot_diffs: [{ slot_id: 9, slot_name: 'Ring 1', status: 'matched', equipped_item: { item_name: 'Deadly Ring', quality: 4, enchantment_description: 'Adds 169 |cffffffMagicka|r Recovery.' } }],
      glyphs: [{ name: 'Truly Superb Glyph of Increase Physical Harm', wanted: 'Weapon and Spell Damage', slots: [9], offer: { game_item_id: 44, price: 1500, location: 'Mournhold', guild_name: 'Glyph Guild' } }, { name: 'Reduce Cost', wanted: 'Reduce Cost', slots: [9], offer: null }],
      materials: [{ name: 'Chromium Plating', slots: [9], offer: { game_item_id: 45, price: 90000, location: 'Alinor', guild_name: 'Mats' } }] });
    deals();
    open();
    const list = (await screen.findByRole('heading', { name: 'Enchantments to change' })).closest('section');
    expect([...list.querySelectorAll('li')].map(row => row.textContent)).toEqual(['Truly Superb Glyph of Increase Physical HarmRing 1Mournhold, Glyph Guildfrom 1,500g', 'Reduce CostRing 1Not listed']);
    expect(within(list).getByRole('link')).toHaveAttribute('href', '/items/44?server=NA');
    const gear = within(screen.getByRole('region', { name: 'Gear' }));
    const materials = screen.getByRole('heading', { name: 'Materials to raise quality' }).closest('section');
    expect(materials.querySelector('li')).toHaveTextContent('Chromium PlatingRing 1Alinor, Matsfrom 90,000g each');
    expect(gear.getByText('Deadly Ring').closest('summary')).toHaveTextContent(/Worn.*Other enchantment.*Lower quality/);
    await userEvent.click(gear.getByText('Deadly Ring'));
    expect(gear.getByText('Quality now').nextSibling).toHaveTextContent('Epic');
    expect(gear.getByText('Enchantment now').nextSibling).toHaveTextContent('Adds 169 Magicka Recovery.');
  });

  it('says on each missing piece what it costs, or where it comes from', async () => {
    const robe = { ...item, slot_id: 2, slot_name: 'Chest', item_name: 'Trial Robe', is_tradeable: 0, source_location: 'Trial - Cloudrest' };
    const hat = { ...item, slot_id: 0, slot_name: 'Head', item_name: 'Deadly Hat' };
    mocks.fetchBuildById.mockResolvedValue({ success: true, build: { ...build, items: [item, robe, hat] } });
    mocks.fetchBuildGearDiff.mockResolvedValue({ success: true, slot_diffs: [{ slot_id: 9, status: 'trait_mismatch' }, { slot_id: 2, status: 'missing' }, { slot_id: 0, status: 'matched' }] });
    deals(needed({}, offer()), needed({ slot_id: 2, item_name: 'Trial Robe', is_tradeable: 0, source_location: 'Trial - Cloudrest' }));
    open();
    const gear = within(await screen.findByRole('region', { name: 'Gear' }));
    const row = name => gear.getByText(name).closest('summary');
    await waitFor(() => expect(row('Deadly Ring')).toHaveTextContent(/Wrong trait.*from 900g/));
    expect(row('Trial Robe')).toHaveTextContent('Not sold');
    expect(row('Deadly Hat')).toHaveTextContent(/Worn$/);
    await userEvent.click(gear.getByText('Trial Robe'));
    expect(gear.getByText('Comes from').nextSibling).toHaveTextContent('Trial - Cloudrest');
  });

  it('says when nothing is for sale, when everything is worn and when loading fails', async () => {
    deals(needed({}));
    const first = open();
    expect(await screen.findByText(/None of the missing pieces are for sale in North America/)).toBeVisible();
    first.unmount();
    deals();
    const second = open();
    expect(await screen.findByText(/Nothing left to buy/)).toBeVisible();
    second.unmount();
    mocks.fetchBuildDeals.mockResolvedValueOnce({ success: false });
    const third = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Nothing left to buy/)).toBeVisible();
    third.unmount();
    mocks.fetchBuildById.mockResolvedValueOnce({ success: false, error: 'Build not found.' });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('No such build');
    expect(screen.getByRole('link', { name: 'See all builds' })).toHaveAttribute('href', '/builds');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('sends people from an empty Europe list to where the listings are', async () => {
    const user = userEvent.setup();
    const slot = { slot_id: 4, slot_name: 'Main Hand 1', item_name: 'Deadly Dagger', is_tradeable: 1, wanted_trait: 'Precise', listings: [] };
    mocks.fetchBuildDeals.mockResolvedValue({ success: true, deals_by_slot: [slot] });
    render(<MemoryRouter initialEntries={['/builds/1?server=EU']}><Routes><Route path="/builds/:buildId" element={<BuildPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/Only PC\/Mac North America has listings so far/)).toBeVisible();
    expect(screen.getByText('Front bar, Precise')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Show North America' }));
    await waitFor(() => expect(mocks.fetchBuildDeals.mock.lastCall[1].server).toBe('NA'));
    expect(await screen.findByText('None of the missing pieces are for sale in North America right now.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Request Deadly Dagger, Front bar' })).toHaveAttribute('href', expect.stringMatching(/^\/requests\/new\?server=NA&item=Deadly\+Dagger&trait=Precise/));
  });

  it('lets only the owner delete a build, after asking', async () => {
    mocks.fetchBuildById.mockResolvedValue({ success: true, build: { ...build, is_curated: 0 } });
    mocks.deleteBuild.mockResolvedValue({ success: true });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete build' }));
    expect(mocks.deleteBuild).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete build' }));
    expect(await screen.findByText('Build list')).toBeVisible();
    confirm.mockRestore();
  });
});
