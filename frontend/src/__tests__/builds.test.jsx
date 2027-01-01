import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BuildExplorer } from '../pages/BuildExplorer';
import { BuildCreatorModal } from '../components/builds/BuildCreatorModal';
import BuildPage from '../pages/BuildPage';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 1, role: 'user' } },
  fetchBuilds: vi.fn(), deleteCustomBuild: vi.fn(), createCustomBuild: vi.fn(),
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
    expect(screen.getByRole('link', { name: 'Sign in to create a build' })).toHaveAttribute('href', '/login');
  });

  it('lists builds as rows, pages through them and restarts at page 1 when a filter changes', async () => {
    mocks.fetchBuilds.mockResolvedValue({ success: true, total: 60, builds: [{ ...build, sets: ['Deadly Strike'], tradeable_items: 4, bop_items: 9 }] });
    render(<MemoryRouter initialEntries={['/builds?page=2']}><BuildExplorer /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: build.title });
    expect(link).toHaveAttribute('href', '/builds/1');
    expect(link.closest('tr')).toHaveTextContent('Deadly Strike4 of 13Example');
    expect(screen.getByRole('status')).toHaveTextContent('60 builds');
    expect(mocks.fetchBuilds.mock.lastCall[0].offset).toBe(25);
    fireEvent.change(screen.getByRole('combobox', { name: 'From' }), { target: { value: 'players' } });
    await waitFor(() => expect(mocks.fetchBuilds.mock.lastCall[0]).toMatchObject({ is_curated: 0, offset: 0 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from filter' }));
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

  it('preserves creator validation, all thirteen slots and the exact save contract', async () => {
    const onClose = vi.fn(), onBuildCreated = vi.fn();
    render(<MemoryRouter><BuildCreatorModal onClose={onClose} onBuildCreated={onBuildCreated} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Save build' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a title.');
    expect(mocks.createCustomBuild).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '  My equipment plan  ' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Build class' }), { target: { value: 'Necromancer' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Build role' }), { target: { value: 'Magicka DPS' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: '  Rotation notes  ' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Head trait' }), { target: { value: 'Infused' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Head enchantment' }), { target: { value: 'Max Magicka' } });
    expect(screen.getAllByRole('button', { name: /^Change set for / })).toHaveLength(13);
    fireEvent.click(screen.getByRole('button', { name: 'Save build' }));
    await waitFor(() => expect(mocks.createCustomBuild).toHaveBeenCalledOnce());
    const payload = mocks.createCustomBuild.mock.lastCall[0];
    expect(payload).toMatchObject({ title: 'My equipment plan', description: 'Rotation notes', class: 'Necromancer', role: 'Magicka DPS' });
    expect(payload).not.toHaveProperty('author');
    expect(payload.items).toHaveLength(13);
    expect(payload.items[0]).toMatchObject({ slot_id: 0, set_name: 'Stormfist', trait_name: 'Infused', enchantment: 'Max Magicka', is_tradeable: 0 });
    expect(onBuildCreated).toHaveBeenCalledExactlyOnceWith(8);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('traps the nested set picker, restores its opener, and keeps selected-set resolution', async () => {
    const user = userEvent.setup(), onClose = vi.fn();
    render(<MemoryRouter><BuildCreatorModal onClose={onClose} /></MemoryRouter>);
    await waitFor(() => expect(mocks.fetchSets).toHaveBeenCalledWith({ limit: 1000 }));
    const opener = screen.getByRole('button', { name: 'Change set for Head' });
    await user.click(opener);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    const picker = screen.getByRole('dialog', { name: 'Set for Head' });
    expect(picker).toContainElement(document.activeElement);
    await user.keyboard('{Escape}');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    await user.click(opener);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Set for Head' })).getByRole('button', { name: /Order's Wrath/ }));
    await waitFor(() => expect(mocks.resolveSetItem).toHaveBeenCalledExactlyOnceWith({ set: "Order's Wrath", slot_id: 0, slot_name: 'Head', weight: 'Medium', weapon: 'Dagger' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(await screen.findByText("Order's Wrath Hat")).toBeVisible();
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

  it('starts with a character of the build’s class and follows the choices', async () => {
    mocks.fetchCharacters.mockResolvedValue({ characters: [{ id: 1, name: 'Summonerofthedead', class: 'Necromancer' }, { id: 2, name: 'Beam Mage', class: 'Arcanist' }] });
    open();
    expect(await screen.findByText('Beam Mage wears 0 of 1 pieces')).toBeVisible();
    expect(mocks.fetchBuildGearDiff).toHaveBeenLastCalledWith('1', 2);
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
    expect(screen.getByText('Left to pay').nextSibling).toHaveTextContent('100g');
    expect(screen.getByText('Arcane instead of Bloodthirsty')).toBeVisible();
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
    expect(await screen.findByRole('alert')).toHaveTextContent('Build not found.');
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
