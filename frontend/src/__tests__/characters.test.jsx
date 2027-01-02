import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { buildSets, countSets, gearFacts, gearQuality, gearTrait } from '../lib/gear';
import { shortGold, shortTime } from '../lib/research';
import { researchMarketplaceUrl as getMarketplaceUrlForTrait } from '../lib/marketplaceFilters';
import CharacterManager from '../pages/CharacterManager';
import CharacterPage from '../pages/CharacterPage';
import TraitTracker from '../pages/TraitTracker';

const mocks = vi.hoisted(() => ({
  user: { id: 1 }, fetchCharacters: vi.fn(), fetchCharacterProfile: vi.fn(), fetchClosestBuilds: vi.fn(), fetchBuildCosts: vi.fn(), deleteCharacter: vi.fn(),
  fetchUploadKeys: vi.fn(), createUploadKey: vi.fn(),
  fetchGameAccounts: vi.fn(), changeGameAccount: vi.fn(), restoreCharacter: vi.fn(),
  fetchCharacterTraits: vi.fn(), fetchTraitMarketMatches: vi.fn(),
}));
vi.mock('../api/api', async importOriginal => ({ ...await importOriginal(), ...mocks }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, loading: false }) }));
vi.mock('@/components/ui/navbar', () => ({ default: () => <nav /> }));

const CHARACTERS = [
  { id: 1, name: 'First Hero', class: 'Templar', level: 50, alliance: 2, master_crafter_unlocked: 1, last_sync_at: '2030-01-02 23:30:00',
    research: { known: 81, total: 324 }, gear: [{ slot: 'head', item: { item_icon: 'hat.png', quality: 5 } }, { slot: 'chest', item: null }] },
  { id: 2, name: 'Second Hero', class: 'Warden', level: 12, alliance: 1, master_crafter_unlocked: 0, last_sync_at: null },
];
const HAT = { item_name: 'Order Hat', set_name: "Order's Wrath", trait_name: 'Divines', quality: 5, equip_type: 1, item_icon: 'hat.png', enchantment_description: 'Adds 800 Magicka' };
const BOW = { item_name: 'Order Bow', set_name: "Order's Wrath", trait_id: 3, quality: 4, equip_type: 6 };
const SLOTS = [{ slot: 'head', name: 'Head', item: HAT }, { slot: 'chest', name: 'Chest', item: null }, { slot: 'main', name: 'Front bar', item: null }, { slot: 'back-main', name: 'Back bar', item: BOW }];
const trait = (trait_id, trait_name, research_status, completes_at) => ({ trait_id, trait_name, research_status, completes_at });
const RESEARCH = { success: true, total_researched: 1, total_researching: 1, total_traits: 6, completion_percentage: 16.7, disciplines: [
  { crafting_type: 'Blacksmithing', lines: [
    { equipment_type: 'Axe', traits: [trait(1, 'Powered', 'COMPLETED'), trait(2, 'Charged', 'UNKNOWN'), trait(3, 'Precise', 'UNKNOWN')] },
    { equipment_type: 'Sword', traits: [trait(3, 'Precise', 'UNKNOWN'), trait(1, 'Powered', 'RESEARCHING', '2099-01-01 00:00:00'), trait(2, 'Charged', 'UNKNOWN')] }] }] };
const MARKET = { success: true, available_matches_count: 1, matches: [
  { crafting_type: 'Blacksmithing', equipment_type: 'Axe', trait_id: 2, trait_name: 'Charged', cheapest_listing: { item_name: 'Charged Axe', price: 1200, guild_name: 'Test Guild', location: 'Vivec City' } },
  { crafting_type: 'Blacksmithing', equipment_type: 'Axe', trait_id: 3, trait_name: 'Precise', cheapest_listing: null }] };

function Address() { const { pathname, search } = useLocation(); return <output aria-label="Address">{pathname + search}</output>; }
const open = path => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/characters" element={<CharacterManager />} /><Route path="/characters/:characterId" element={<CharacterPage />} />
  <Route path="/traits" element={<TraitTracker />} /></Routes><Address /></MemoryRouter>);

beforeEach(() => {
  mocks.fetchBuildCosts.mockReset().mockResolvedValue({ success: false });
  mocks.user = { id: 1 };
  mocks.fetchCharacters.mockReset().mockResolvedValue({ success: true, characters: CHARACTERS });
  mocks.fetchCharacterProfile.mockReset().mockResolvedValue({ success: true, character: CHARACTERS[0], slots: SLOTS });
  mocks.fetchClosestBuilds.mockReset().mockResolvedValue({ success: true, total: 7, builds: [{ id: 3, title: 'Radiant Healer', role: 'Healer', worn: 2, total: 13, can_buy: 4 }] });
  mocks.fetchGameAccounts.mockReset().mockResolvedValue({ success: true, eso_handle: '@Ann', accounts: [], removed: [] });
  mocks.fetchUploadKeys.mockReset().mockResolvedValue({ success: true, keys: [] });
  mocks.createUploadKey.mockReset().mockResolvedValue({ success: true, secret: 'upload_first' });
  mocks.changeGameAccount.mockReset().mockResolvedValue({ success: true });
  mocks.restoreCharacter.mockReset().mockResolvedValue({ success: true });
  mocks.deleteCharacter.mockReset().mockResolvedValue({ success: true });
  mocks.fetchCharacterTraits.mockReset().mockResolvedValue(RESEARCH);
  mocks.fetchTraitMarketMatches.mockReset().mockResolvedValue(MARKET);
});

describe('characters', () => {
  it('lists characters and filters them', async () => {
    open('/characters');
    const [first, second] = await screen.findAllByRole('listitem');
    expect(first).toHaveTextContent(/First Hero.*Level 50, Templar, Ebonheart Pact.*Wears 1 piece.*81 of 324 traits/);
    expect(first.querySelectorAll('.item-slot')).toHaveLength(2);
    expect(within(first).getByRole('link', { name: 'Trait research for First Hero' })).toHaveAttribute('href', '/traits?character=1');
    expect(second).toHaveTextContent(/Second Hero.*No gear yet/);
    expect(second).not.toHaveTextContent('Updated');
    expect(first).toHaveTextContent(/Updated (\d+ (min|hr|days?) ago|just now)/);
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), { target: { value: 'Warden' } });
    expect(screen.queryByText('First Hero')).not.toBeInTheDocument();
    expect(screen.getByText('1 character')).toBeVisible();
  });

  it('opens a character with its gear, set counts and the builds it is closest to', async () => {
    const user = userEvent.setup();
    open('/characters');
    await user.click(await screen.findByRole('link', { name: 'First Hero' }));
    expect(screen.getByLabelText('Address')).toHaveTextContent('/characters/1');
    expect(await screen.findByRole('heading', { name: 'First Hero', level: 1 })).toBeVisible();
    const gear = within(screen.getByRole('region', { name: 'Gear' }));
    expect(gear.getByText('Chest').parentElement).toHaveTextContent('Empty');
    expect(gear.getByText('Adds 800 Magicka')).not.toBeVisible();
    await user.click(gear.getByText('Order Hat'));
    expect(gear.getByText('Adds 800 Magicka')).toBeVisible();
    expect(screen.getByRole('row', { name: "Order's Wrath 1 3" })).toBeVisible();
    const set = screen.getByRole('link', { name: "Order's Wrath" });
    expect(set).toHaveAttribute('href', "/sets/Order's%20Wrath");
    act(() => set.focus()); // Its pieces stay as they are, the rest step back.
    expect(gear.getByText('Order Hat').closest('li')).not.toHaveClass('is-aside');
    expect(gear.getByText('Chest').closest('li')).toHaveClass('is-aside');
    act(() => set.blur());
    expect(gear.getByText('Chest').closest('li')).not.toHaveClass('is-aside');
    const builds = within(screen.getByRole('region', { name: 'Shop for a build' }));
    expect(await builds.findByRole('link', { name: 'Radiant Healer' })).toHaveAttribute('href', '/builds/3?character=1');
    expect(builds.getByText('Healer, wears 2 of 13, 4 to buy')).toBeVisible();
    expect(builds.getByRole('link', { name: 'All 7 builds' })).toHaveAttribute('href', '/builds?class=Templar');
    expect(screen.getByRole('link', { name: 'Trait research' })).toHaveAttribute('href', '/traits?character=1');
  });

  it('shows what finishing a build costs, counting only what the character still needs', async () => {
    mocks.fetchBuildCosts.mockResolvedValue({ success: true, costs: { 3: { needed: 11, listed: 3, gold: 4200 } } });
    open('/characters/1');
    const build = (await screen.findByRole('link', { name: 'Radiant Healer' })).closest('li');
    await waitFor(() => expect(build).toHaveTextContent('Healer, wears 2 of 13, 4,200g for 3 of 11 pieces left'));
    expect(mocks.fetchBuildCosts).toHaveBeenCalledWith('3', { server: 'NA', characterId: 1 });
  });

  it('offers started builds first, then others, and finished ones only when nothing else is left', async () => {
    const build = (id, title, worn, can_buy) => ({ id, title, role: 'Healer', worn, total: 12, can_buy });
    mocks.fetchClosestBuilds.mockResolvedValue({ success: true, total: 3, builds: [build(3, 'Finished', 12, 0), build(4, 'Started', 2, 0), build(5, 'Not started', 0, 9)] });
    const view = open('/characters/1');
    expect(await screen.findByText('Healer, wears 2 of 12, nothing to buy')).toBeVisible();
    expect(screen.queryByText('Finished')).toBeNull();
    expect(screen.queryByText('Not started')).toBeNull();
    expect(screen.getByRole('link', { name: 'All 3 builds' })).toBeVisible();
    view.unmount();
    mocks.fetchClosestBuilds.mockResolvedValue({ success: true, total: 2, builds: [build(3, 'Finished', 12, 0), build(5, 'Not started', 0, 9)] });
    const other = open('/characters/1');
    expect(await screen.findByText('Not started')).toBeVisible();
    expect(screen.queryByText('Finished')).toBeNull();
    expect(screen.getByText(/Choose a build to see/)).toBeVisible();
    other.unmount();
    mocks.fetchClosestBuilds.mockResolvedValue({ success: true, total: 1, builds: [build(3, 'Finished', 12, 0)] });
    open('/characters/1');
    expect(await screen.findByText('Healer, wears 12 of 12, complete')).toBeVisible();
  });

  it('keeps the gear when builds can’t be compared, and says when a character has none', async () => {
    mocks.fetchClosestBuilds.mockResolvedValue({ success: false });
    const view = open('/characters/1');
    expect(await screen.findByText('Order Hat')).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t compare builds');
    view.unmount();
    mocks.fetchCharacterProfile.mockResolvedValueOnce({ success: false, error: 'Character not found.' });
    const missing = open('/characters/1');
    expect(await screen.findByRole('alert')).toHaveTextContent('No such character');
    expect(screen.getByRole('link', { name: 'See your characters' })).toHaveAttribute('href', '/characters');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    missing.unmount();
    mocks.fetchCharacterProfile.mockResolvedValueOnce({ success: false, error: 'The server is busy.' });
    open('/characters/1');
    expect(await screen.findByRole('alert')).toHaveTextContent('The server is busy.');
    mocks.fetchCharacterProfile.mockResolvedValue({ success: true, character: { ...CHARACTERS[1], last_sync_at: '2027-01-01 10:00:00' }, slots: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No gear yet/)).toBeVisible();
    expect(screen.queryByText(/Gear updated/)).toBeNull();
  });

  it('asks signed-out visitors to sign in and comes back afterwards', () => {
    mocks.user = null;
    open('/characters/1');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(mocks.fetchCharacterProfile).not.toHaveBeenCalled();
  });

  it('removes a character only after confirming, and can put it back', async () => {
    const user = userEvent.setup();
    mocks.fetchGameAccounts.mockResolvedValue({ success: true, eso_handle: '@Ann', accounts: [], removed: [{ id: 9, name: 'Old Hero' }] });
    open('/characters');
    await user.click(await screen.findByRole('button', { name: 'Put back Old Hero' }));
    expect(mocks.restoreCharacter).toHaveBeenCalledExactlyOnceWith(9);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await user.click(await screen.findByRole('button', { name: 'Remove Second Hero' }));
    expect(mocks.deleteCharacter).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove Second Hero' }));
    expect(mocks.deleteCharacter).toHaveBeenCalledExactlyOnceWith(2);
    confirm.mockRestore();
  });

  it('asks before adding an ESO account, says what changes, and can disconnect it', async () => {
    const user = userEvent.setup();
    const account = { id: 4, account_name: '@ann.test', server: 'NA', status: 'waiting', roster_at: 1790000000, characters: ['First Hero', 'New Hero'], existing: ['First Hero'] };
    const answer = changes => ({ success: true, eso_handle: '@Ann', accounts: [{ ...account, ...changes }], removed: [] });
    mocks.fetchGameAccounts.mockResolvedValue(answer());
    open('/characters');
    const card = await screen.findByRole('region', { name: 'New ESO account @ann.test' });
    expect(card).toHaveTextContent('2 characters on North America: First Hero, New Hero');
    expect(card).toHaveTextContent('First Hero is already here and will be kept');
    expect(card).toHaveTextContent('change from @Ann to @ann.test');
    expect(mocks.changeGameAccount).not.toHaveBeenCalled();
    mocks.changeGameAccount.mockResolvedValueOnce({ success: false, error: 'Try later.' });
    await user.click(within(card).getByRole('button', { name: 'Yes, add 2 characters' }));
    expect(await screen.findByText('Try later.')).toBeVisible();
    mocks.fetchGameAccounts.mockResolvedValue(answer({ status: 'linked' }));
    await user.click(within(card).getByRole('button', { name: 'Yes, add 2 characters' }));
    expect(mocks.changeGameAccount).toHaveBeenLastCalledWith(4, 'connect');
    const disconnect = await screen.findByRole('button', { name: 'Disconnect @ann.test (North America)' });
    expect(mocks.fetchCharacters).toHaveBeenCalledTimes(2);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await user.click(disconnect);
    expect(mocks.changeGameAccount).toHaveBeenCalledTimes(2);
    await user.click(disconnect);
    expect(mocks.changeGameAccount).toHaveBeenLastCalledWith(4, 'ignore');
    confirm.mockRestore();
  });

  it('tells signed-out, empty and failed apart', async () => {
    mocks.user = null;
    const view = open('/characters');
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(mocks.fetchCharacters).not.toHaveBeenCalled();
    view.unmount();
    mocks.user = { id: 1 };
    mocks.fetchCharacters.mockResolvedValueOnce({ success: false, characters: [] });
    open('/characters');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('Add your characters')).not.toBeInTheDocument();
    mocks.fetchCharacters.mockResolvedValueOnce({ success: true, characters: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Add your characters')).toBeVisible();
  });
});

describe('a player without characters', () => {
  // The first act lets the page start listening.
  const back = async () => { await act(async () => {}); await act(async () => { window.dispatchEvent(new Event('focus')); }); };
  beforeEach(() => mocks.fetchCharacters.mockResolvedValue({ success: true, characters: [] }));

  it('sees every step, makes a key there, and keeps it on screen when looking again fails', async () => {
    open('/characters');
    const steps = within(await screen.findByRole('region', { name: 'Add your characters' }));
    expect(steps.getAllByRole('heading', { level: 3 }).map(step => step.textContent)).toEqual(['Install the addon', 'Make an upload key', 'Start the uploader', 'Play a character']);
    expect(steps.getByRole('link', { name: 'pick a build' })).toHaveAttribute('href', '/builds');
    await waitFor(() => expect(steps.getByRole('button', { name: 'New key' })).toBeEnabled());
    await userEvent.click(steps.getByRole('button', { name: 'New key' }));
    mocks.fetchCharacters.mockResolvedValue({ success: false });
    await back();
    expect(screen.getByDisplayValue('upload_first')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sees characters or an account to confirm on coming back, without the steps', async () => {
    const view = open('/characters');
    await screen.findByText('Add your characters');
    mocks.fetchCharacters.mockResolvedValue({ success: true, characters: CHARACTERS });
    await back();
    expect(await screen.findByText('First Hero')).toBeVisible();
    expect(screen.queryByText('Add your characters')).toBeNull();
    view.unmount();
    mocks.fetchCharacters.mockResolvedValue({ success: true, characters: [] });
    open('/characters');
    await screen.findByText('Add your characters');
    mocks.fetchGameAccounts.mockResolvedValue({ success: true, eso_handle: '@Ann', removed: [], accounts: [{ id: 4, account_name: '@Ann', server: 'NA', status: 'waiting', characters: ['New One'], existing: [] }] });
    await back();
    expect(await screen.findByRole('button', { name: 'Yes, add 1 character' })).toBeVisible();
    expect(screen.queryByText('Add your characters')).toBeNull();
  });

  it('is sent there from trait research', async () => {
    open('/traits');
    expect(await screen.findByRole('link', { name: 'Add your characters' })).toHaveAttribute('href', '/characters');
  });
});

describe('gear facts', () => {
  it('counts two-handed weapons twice and only on their own bar', () => {
    expect(countSets(SLOTS)).toEqual([{ name: "Order's Wrath", front: 1, back: 3 }]);
  });
  it('counts a build’s sets the same way, and says when the bars differ', () => {
    const piece = (slot_id, set_name, item_type = 'Light Armor') => ({ slot_id, set_name, item_type });
    const body = [piece(1, 'Rallying Cry'), piece(9, 'Rallying Cry'), piece(11, 'Rallying Cry')];
    expect(buildSets([...body, piece(4, 'Rallying Cry', 'Two-Handed Greatsword'), piece(20, 'Wrath', 'Ice Staff')])).toEqual([
      { name: 'Rallying Cry', count: 5, note: '3 on the back bar' }, { name: 'Wrath', count: 2, note: 'back bar only' }]);
    // With one bar there is nothing to compare.
    expect(buildSets([...body, piece(4, 'Wrath', 'Dagger'), piece(5, 'Wrath', 'Dagger')])).toEqual([
      { name: 'Rallying Cry', count: 3, note: '' }, { name: 'Wrath', count: 2, note: '' }]);
  });
  it('says the level of worn gear only when it is below 50', () => {
    const level = item_link => gearFacts({ item_link }).filter(([label]) => label === 'Level');
    expect(level('|H1:item:1:30:42:0:0|h|h')).toEqual([['Level', 42]]);
    for (const link of ['|H1:item:1:364:50:0:0|h|h', '|H0:item:1|h|h', '', undefined]) expect(level(link)).toEqual([]);
  });
  it('never invents a quality or trait', () => {
    expect(gearQuality({ quality: 26848, item_link: '' }).name).toBe('');
    expect(gearQuality({ item_link: '|H1:item:1:364:50:5:22|h|h' }).name).toBe(''); // The 5 is an enchantment.
    expect([gearTrait({ trait_id: 3 }), gearTrait({ trait_id: 370 }), gearTrait({ trait_name: 'None' })]).toEqual(['Precise', '', '']);
  });
});

describe('trait research', () => {
  it('states each trait in words, puts it under the right column, and links missing ones', async () => {
    open('/traits');
    const row = async name => within(await screen.findByRole('row', { name: new RegExp(`^${name}`) })).getAllByRole('cell').map(cell => cell.querySelector('.sr-only')?.textContent || cell.textContent);
    expect(screen.queryByText('Not known')).toBeNull();
    const [axe, sword] = await row('Powered');
    expect(axe).toBe('Known');
    expect(sword).toMatch(/^Researching, \d+ days left$/);
    await waitFor(async () => expect(await row('Charged')).toEqual(['1.2k', 'Not known, none for sale']));
    expect(await row('Precise')).toEqual(['Not known, none for sale', 'Not known, none for sale']);
    expect(screen.getAllByRole('columnheader').map(header => header.textContent)).toEqual(['Axe1/3', 'Sword0/3']);
    const link = screen.getByRole('link', { name: 'Axe, Charged: not known, from 1,200g' });
    expect(Object.fromEntries(new URL(link.href).searchParams)).toMatchObject({ server: 'NA', weapon: 'axe', trait: 'Charged' });
    expect(screen.getByText(/of 6 traits known, 1 in progress/)).toHaveTextContent('1 of 6 traits known, 1 in progress');
  });

  it('shortens prices and times without changing what they mean', () => {
    expect([0.4, 153, 999, 1000, 1621, 9949, 9960, 23400, 999499, 999600, 2450000].map(shortGold)).toEqual(['0', '153', '999', '1k', '1.6k', '9.9k', '10k', '23k', '999k', '1m', '2.5m']);
    expect([-1, 0.5, 30, 47.5, 72].map(hours => shortTime(hours * 3600000, 0))).toEqual(['done', '1h', '30h', '2d', '3d']);
  });

  it('keeps the character, server and tab in the address and lists items to research', async () => {
    const user = userEvent.setup();
    open('/traits?character=2');
    await user.click(await screen.findByRole('button', { name: 'Items to research (1)' }));
    expect(mocks.fetchCharacterTraits).toHaveBeenLastCalledWith(2);
    expect(screen.getByRole('row', { name: /Charged Axe.*Axe, Charged.*1,200g.*Vivec City/ })).toBeVisible();
    await user.type(screen.getByRole('searchbox'), 'summerset');
    expect(await screen.findByText('No matches')).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'EU' } });
    await waitFor(() => expect(mocks.fetchTraitMarketMatches).toHaveBeenLastCalledWith(2, { server: 'EU', limitPerTrait: 1 }));
    expect(screen.getByLabelText('Address')).toHaveTextContent('character=2');
  });

  it('still shows research when prices fail to load', async () => {
    mocks.fetchTraitMarketMatches.mockResolvedValue({ success: false });
    open('/traits');
    expect(await screen.findByRole('row', { name: /^Powered/ })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Items to research' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load prices');
  });
});

describe('research links', () => {
  it('preserves structured market destinations without changing category/trait contracts', () => {
    const weapon = new URL(getMarketplaceUrlForTrait('Blacksmithing', 'Axe', 'Precise'), 'https://example.test');
    expect(Object.fromEntries(weapon.searchParams)).toEqual({ server: 'NA', platform: 'PC', weapon: 'axe', trait: 'Precise', category: 'Weapons', subcategory: 'One-Handed Axe' });
    const armor = new URL(getMarketplaceUrlForTrait('Clothier', 'Robe', 'Divines'), 'https://example.test');
    expect(armor.searchParams.get('subcategory')).toBe('Light Armor');
    const jewelry = new URL(getMarketplaceUrlForTrait('Jewelry', 'Ring', 'Bloodthirsty'), 'https://example.test');
    expect(jewelry.searchParams.get('category')).toBe('Jewelry');
    expect(jewelry.searchParams.get('subcategory')).toBe('Ring');
  });

  it.each([
    ['Blacksmithing', 'Mace', 'Weapons', 'One-Handed Mace'],
    ['Blacksmithing', 'Sword', 'Weapons', 'One-Handed Sword'],
    ['Blacksmithing', 'Dagger', 'Weapons', 'Dagger'],
    ['Blacksmithing', 'Battle Axe', 'Weapons', 'Two-Handed Axe'],
    ['Blacksmithing', 'Maul', 'Weapons', 'Two-Handed Mace'],
    ['Blacksmithing', 'Greatsword', 'Weapons', 'Two-Handed Sword'],
    ['Blacksmithing', 'Helm', 'Apparel', 'Heavy Armor'],
    ['Clothier', 'Hat', 'Apparel', 'Light Armor'],
    ['Clothier', 'Jack', 'Apparel', 'Medium Armor'],
    ['Woodworking', 'Bow', 'Weapons', 'Bow'],
    ['Woodworking', 'Inferno Staff', 'Weapons', 'Destruction Staff'],
    ['Woodworking', 'Restoration Staff', 'Weapons', 'Restoration Staff'],
    ['Woodworking', 'Shield', 'Apparel', 'Shield'],
    ['Jewelry', 'Necklace', 'Jewelry', 'Necklace'],
  ])('preserves %s / %s structured search navigation', (discipline, equipment, category, subcategory) => {
    const url = new URL(getMarketplaceUrlForTrait(discipline, equipment, 'Infused'), 'https://example.test');
    expect(url.pathname).toBe('/marketplace');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ server: 'NA', trait: 'Infused', category, subcategory });
  });
});

describe('dialog keyboard presentation', () => {
  function Example() {
    const [open, setOpen] = useState(false);
    const panel = useDialogFocus(open, () => setOpen(false));
    return <><button onClick={() => setOpen(true)}>Open profile</button>{open && <div ref={panel} tabIndex={-1} role="dialog" aria-label="Equipment"><button>First</button><div style={{ display: 'none' }}><button>Hidden</button></div><button>Last</button></div>}</>;
  }

  it('does nothing while closed, traps focus, closes with Escape, and restores the opener', async () => {
    const user = userEvent.setup();
    document.body.style.overflow = 'auto';
    render(<Example />);
    expect(document.body.style.overflow).toBe('auto');
    const opener = screen.getByRole('button', { name: 'Open profile' });
    await user.click(opener);
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('auto');
  });

  it('releases scroll lock when an open dialog is unmounted', async () => {
    document.body.style.overflow = '';
    const { unmount } = render(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Open profile' }));
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('dismisses only the top nested dialog and keeps the outer dialog focus and scroll lock', async () => {
    function NestedDialogs() {
      const [open, setOpen] = useState(false);
      const [childOpen, setChildOpen] = useState(false);
      const parentPanel = useDialogFocus(open, () => setOpen(false));
      const childPanel = useDialogFocus(open && childOpen, () => setChildOpen(false));
      return <>
        <button onClick={() => setOpen(true)}>Open outer dialog</button>
        {open && <div role="dialog" aria-label="Outer dialog" ref={parentPanel} tabIndex={-1}>
          <button onClick={() => setChildOpen(true)}>Open inner dialog</button>
          {childOpen && <div role="dialog" aria-label="Inner dialog" ref={childPanel} tabIndex={-1}>
            <button>Inner first</button><button>Inner last</button>
          </div>}
        </div>}
      </>;
    }
    const user = userEvent.setup();
    document.body.style.overflow = 'auto';
    render(<NestedDialogs />);
    const opener = screen.getByRole('button', { name: 'Open outer dialog' });
    await user.click(opener);
    const innerOpener = screen.getByRole('button', { name: 'Open inner dialog' });
    await user.click(innerOpener);
    expect(screen.getByRole('button', { name: 'Inner first' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Inner last' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Inner dialog' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Outer dialog' })).toBeVisible();
    expect(innerOpener).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe('auto');
  });
});
