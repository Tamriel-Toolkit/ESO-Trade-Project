import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import BuildEditor from '../pages/BuildEditor';
import { loadDraft } from '../lib/buildDraft';
import { forgetShopping, markedSlots, saveMarkedSlots } from '../lib/shoppingMemory';

const mocks = vi.hoisted(() => ({ auth: { user: { id: 1 } }, createCustomBuild: vi.fn(), fetchCharacterProfile: vi.fn(), fetchCharacters: vi.fn(), fetchSets: vi.fn(), resolveSetItem: vi.fn(), fetchBuildById: vi.fn(), updateBuild: vi.fn() }));
vi.mock('../api/api', () => mocks);
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/components/ui/navbar', () => ({ default: () => <nav /> }));

const set = (name, changes) => ({ name, category: 'Crafted / Overland', is_tradeable: 1, source: 'Crafted', bonuses: ['(5 items) Adds Health'], allowed_weights: ['Light', 'Medium', 'Heavy'], icon_url: 'x.png', ...changes });
const SETS = [set("Order's Wrath"), set('Deadly Strike', { allowed_weights: ['Medium'] }), set('Zaan', { category: 'Monster', is_tradeable: 0, source: 'Undaunted', only: { slots: ['head', 'shoulders'], weapons: [] } }),
  set('Long Shot', { category: 'Arena / Special', is_tradeable: 0, source: 'Arena', only: { slots: [], weapons: ['Bow'] } }), set('Pale Ring', { category: 'Mythic', is_tradeable: 0, source: 'Antiquities', only: { slots: ['ring'], weapons: [] } })];
const Address = () => { const { pathname, search } = useLocation(); return <output aria-label="Address">{pathname + search}</output>; };
const open = (path = '/builds/new') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/builds/new" element={<BuildEditor />} /><Route path="/builds/:buildId/edit" element={<BuildEditor />} /><Route path="*" element={<p>Elsewhere</p>} /></Routes><Address /></MemoryRouter>);
async function choose(slot, name) {
  await userEvent.click(screen.getByRole('button', { name: new RegExp(`set for ${slot}$|^${slot},(?! ?off hand).*change set$`) }));
  await userEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: new RegExp(name) }));
}
const field = name => screen.getByRole('combobox', { name });

beforeEach(() => {
  localStorage.clear();
  mocks.auth.user = { id: 1 };
  mocks.fetchSets.mockReset().mockResolvedValue({ success: true, sets: SETS });
  mocks.fetchCharacters.mockReset().mockResolvedValue({ characters: [{ id: 7, name: 'First Hero', class: 'Templar' }] });
  mocks.resolveSetItem.mockReset().mockImplementation(async ({ set: name, weight }) => ({ success: true, item_name: `${name} piece`, item_icon: 'y.png', game_item_id: 55, effective_weight: weight }));
  mocks.createCustomBuild.mockReset().mockResolvedValue({ success: true, build_id: 8 });
  mocks.fetchCharacterProfile.mockReset().mockResolvedValue({ success: true, slots: [
    { slot: 'head', item: { item_name: 'Zaan Mask', set_name: 'Zaan', trait_name: 'Infused', quality: 5, enchantment_description: 'Adds 868 Maximum Magicka', item_metadata: { raw: { armor_type: 1 } } } },
    { slot: 'main', item: { item_name: 'Order Bow', set_name: "Perfected Order's Wrath", trait_id: 3, weapon_type: 8, quality: 4 } },
    { slot: 'neck', item: { item_name: 'Plain Necklace', set_name: '' } }, { slot: 'legs', item: null }] });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

it('says what is missing beside the field and moves to it', async () => {
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Save build' }));
  const title = screen.getByRole('textbox', { name: /Title/ });
  expect(title).toHaveFocus();
  expect(title).toHaveAccessibleDescription('Enter a title.');
  expect(screen.getByText('Choose a set for at least one slot.')).toBeVisible();
  await userEvent.type(title, 'A');
  expect(screen.queryByText('Enter a title.')).not.toBeInTheDocument();
  expect(mocks.createCustomBuild).not.toHaveBeenCalled();
});

it('saves the chosen pieces, repeats the last trait and enchantment, and opens the build', async () => {
  open();
  await userEvent.type(screen.getByRole('textbox', { name: /Title/ }), '  My build  ');
  fireEvent.change(field('Class'), { target: { value: 'Necromancer' } });
  await choose('Head', "Order's Wrath");
  fireEvent.change(field('Head trait'), { target: { value: 'Infused' } });
  fireEvent.change(field('Head weight'), { target: { value: 'Heavy' } });
  fireEvent.change(screen.getByLabelText('Head enchantment'), { target: { value: 'Max Health' } });
  await choose('Chest', 'Deadly Strike');
  expect([field('Chest trait').value, field('Chest weight').value, screen.getByLabelText('Chest enchantment').value]).toEqual(['Infused', 'Medium', 'Max Health']);
  await waitFor(() => expect(loadDraft().pieces[2].game_item_id).toBe(55));
  await userEvent.click(screen.getByRole('button', { name: 'Save build' }));
  const payload = mocks.createCustomBuild.mock.lastCall[0];
  expect(payload).toMatchObject({ title: 'My build', class: 'Necromancer', role: 'Magicka DPS' });
  expect(payload).not.toHaveProperty('author');
  expect(payload.items.map(item => [item.slot_id, item.slot_name, item.set_name, item.item_type, item.trait_name, item.enchantment, item.is_tradeable])).toEqual([
    [0, 'Head', "Order's Wrath", 'Heavy Armor', 'Infused', 'Max Health', 1], [2, 'Chest', 'Deadly Strike', 'Medium Armor', 'Infused', 'Max Health', 1]]);
  await waitFor(() => expect(screen.getByLabelText('Address')).toHaveTextContent('/builds/8'));
  expect(localStorage.getItem('eso-build-draft')).toBeNull();
});

it('hides the off hand beside a two-handed weapon and leaves it out', async () => {
  open();
  await userEvent.type(screen.getByRole('textbox', { name: /Title/ }), 'Bow');
  await choose('Front bar, off hand', 'Deadly Strike');
  await choose('Front bar', 'Deadly Strike');
  fireEvent.change(field('Front bar weapon'), { target: { value: 'Bow' } });
  expect(screen.getByText('Not used with a two-handed weapon')).toBeVisible();
  expect(screen.getByText('1 of 13 pieces')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Save build' }));
  expect(mocks.createCustomBuild.mock.lastCall[0].items.map(item => item.slot_id)).toEqual([4]);
});

it('keeps the draft through leaving, a failed save and signing in, until it is discarded', async () => {
  mocks.createCustomBuild.mockResolvedValue({ success: false, error: 'Try later.' });
  const first = open();
  await userEvent.type(screen.getByRole('textbox', { name: /Title/ }), 'Kept');
  await choose('Waist', 'Deadly Strike');
  await userEvent.click(screen.getByRole('button', { name: 'Save build' }));
  expect(await screen.findByText('Try later.')).toBeVisible();
  first.unmount();
  mocks.auth.user = null;
  const second = open();
  expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('Kept');
  expect(screen.getByRole('link', { name: 'Sign in to save' })).toHaveAttribute('href', '/login');
  expect(screen.getByRole('button', { name: /^Waist, ?Deadly Strike.*change set$/ })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('');
  second.unmount();
  localStorage.setItem('eso-build-draft', JSON.stringify({ title: 'Mine', pieces: {} }));
  forgetShopping(1);
  expect(loadDraft().title).toBe('');
});

it('starts from what a character wears, also from a link', async () => {
  open('/builds/new?character=7');
  expect(await screen.findByText('Copied 2 pieces from First Hero. 1 without a set was left out.')).toBeVisible();
  expect(field('Class')).toHaveValue('Templar');
  await waitFor(() => expect(screen.getByLabelText('Address')).toHaveTextContent(/^\/builds\/new$/));
  expect([field('Head trait').value, field('Head weight').value, field('Front bar weapon').value, field('Front bar trait').value]).toEqual(['Infused', 'Light', 'Bow', 'Precise']);
  window.confirm.mockReturnValue(false);
  fireEvent.change(field('Copy gear from'), { target: { value: '7' } });
  expect(mocks.fetchCharacterProfile).toHaveBeenCalledTimes(1);
});

it('fills slots one after the other when gear is copied, but not when one set is chosen', async () => {
  const user = userEvent.setup();
  open('/builds/new?character=7');
  await screen.findByText(/^Copied 2 pieces/);
  const groups = document.querySelector('.editor-groups');
  expect(groups).toHaveClass('is-filling');
  await user.click(screen.getByRole('button', { name: 'Choose a set for Chest' }));
  await user.click(within(screen.getByRole('dialog')).getAllByRole('listitem')[0].querySelector('button'));
  expect(groups).not.toHaveClass('is-filling');
});

it('finds sets by word, offers monster sets only where they fit, and returns to the slot on Escape', async () => {
  open();
  const head = screen.getByRole('button', { name: 'Choose a set for Head' });
  await userEvent.click(head);
  const names = () => within(screen.getByRole('dialog')).getAllByRole('listitem').map(row => row.querySelector('b').textContent);
  await waitFor(() => expect(names()).toEqual(['Deadly Strike', "Order's Wrath", 'Zaan']));
  await userEvent.type(screen.getByRole('searchbox'), 'orders wra');
  expect(names()).toEqual(["Order's Wrath"]);
  await userEvent.keyboard('{Escape}');
  expect(head).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'Choose a set for Legs' }));
  expect(names()).not.toContain('Zaan');
});

it('can try again when the sets do not load', async () => {
  mocks.fetchSets.mockResolvedValueOnce({ success: false });
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Choose a set for Head' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Zaan')).toBeVisible();
});

it('puts one set in several slots, and swaps it everywhere it is used', async () => {
  const user = userEvent.setup();
  const more = async (slot, slots) => {
    await user.click(screen.getByRole('button', { name: new RegExp(`set for ${slot}$|^${slot},(?! ?off hand).*change set$`) }));
    await user.click(screen.getByRole('button', { name: 'More slots' }));
    for (const name of slots) await user.click(screen.getByRole('button', { name, exact: true }));
    return within(screen.getByRole('dialog'));
  };
  const inSlots = () => Object.fromEntries(Object.entries(loadDraft().pieces).map(([id, piece]) => [id, piece.set_name]));
  open();
  let dialog = await more('Chest', ['Hands', 'Ring 1']);
  expect(dialog.getByRole('heading', { name: 'Set for chest and 2 more' })).toBeVisible();
  await user.click(dialog.getByRole('button', { name: /Order's Wrath/ }));
  await waitFor(() => expect(inSlots()).toEqual({ 2: "Order's Wrath", 16: "Order's Wrath", 9: "Order's Wrath" }));
  expect(mocks.resolveSetItem).toHaveBeenCalledTimes(3);
  // A monster set only goes on the head and shoulders, whatever else was chosen.
  dialog = await more('Head', ['Shoulders', 'Legs']);
  await user.click(dialog.getByRole('button', { name: /Zaan/ }));
  await waitFor(() => expect(inSlots()).toMatchObject({ 0: 'Zaan', 3: 'Zaan' }));
  expect(inSlots()[7]).toBeUndefined();
  // Changing a set offers the other slots that have it, not those with another set.
  dialog = await more('Chest', ['Hands']);
  expect(dialog.queryByRole('button', { name: 'Shoulders' })).toBeNull();
  await user.click(dialog.getByRole('button', { name: /Deadly Strike/ }));
  await waitFor(() => expect(inSlots()).toEqual({ 0: 'Zaan', 3: 'Zaan', 2: 'Deadly Strike', 16: 'Deadly Strike', 9: "Order's Wrath" }));
});

const saved = changes => ({ id: 8, user_id: 1, title: 'Old title', description: 'My notes', class: 'Warden', role: 'Tank', is_curated: 0, items: [
  { slot_id: 0, slot_name: 'Head', set_name: "Order's Wrath", item_name: 'Hat', item_type: 'Heavy Armor', armor_weight: 'Heavy', weapon_type: 'Dagger', trait_name: 'Sturdy', enchantment: 'None', quality: 5, is_tradeable: 1 },
  { slot_id: 2, slot_name: 'Chest', set_name: "Order's Wrath", item_name: 'Cuirass', item_type: 'Heavy Armor', armor_weight: 'Heavy', weapon_type: 'Dagger', trait_name: 'Sturdy', enchantment: 'Max Health', quality: 4, is_tradeable: 1 }], ...changes });

it('changes a saved build, keeps its address and forgets the ticks of changed pieces', async () => {
  mocks.fetchBuildById.mockResolvedValue({ success: true, build: saved() });
  mocks.updateBuild.mockReset().mockResolvedValueOnce({ success: false, error: 'Server busy.' }).mockResolvedValue({ success: true, build_id: 8 });
  saveMarkedSlots('bought', 1, 8, 7, new Set([0, 2]));
  saveMarkedSlots('bought', 1, 80, 7, new Set([2]));
  open('/builds/8/edit');
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Old title');
  expect([field('Head weight').value, field('Head trait').value, screen.getByLabelText('Head enchantment').value]).toEqual(['Heavy', 'Sturdy', '']);
  await choose('Chest', 'Deadly Strike');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Server busy.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Elsewhere')).toBeVisible();
  expect(screen.getByLabelText('Address')).toHaveTextContent('/builds/8');
  expect(mocks.updateBuild).toHaveBeenLastCalledWith('8', expect.objectContaining({ title: 'Old title', description: 'My notes', class: 'Warden', role: 'Tank' }));
  expect(mocks.updateBuild.mock.lastCall[1].items.map(item => [item.slot_id, item.set_name, item.quality, item.enchantment])).toEqual([[0, "Order's Wrath", 5, 'None'], [2, 'Deadly Strike', 4, 'Max Health']]);
  expect(mocks.createCustomBuild).not.toHaveBeenCalled();
  expect([...markedSlots('bought', 1, 8, 7)]).toEqual([0]);
  expect([...markedSlots('bought', 1, 80, 7)]).toEqual([2]);
  expect(localStorage.getItem('eso-build-draft')).toBeNull();
});

it('keeps the changes to a saved build while the same person signs in again', async () => {
  mocks.fetchBuildById.mockResolvedValue({ success: true, build: saved() });
  const page = () => <MemoryRouter initialEntries={['/builds/8/edit']}><Routes><Route path="/builds/:buildId/edit" element={<BuildEditor />} /></Routes></MemoryRouter>;
  const { rerender, unmount } = render(page());
  const title = await screen.findByRole('textbox', { name: /Title/ });
  await userEvent.clear(title);
  await userEvent.type(title, 'New title');
  mocks.auth.user = null;
  rerender(page());
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible();
  unmount();
  mocks.auth.user = { id: 1 };
  const back = open('/builds/8/edit');
  await waitFor(() => expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('New title'));
  back.unmount();
  // Given back once. After that the saved build counts again.
  open('/builds/8/edit');
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Old title');
});

it('does not open someone else’s build for changes, and says when one can’t be loaded', async () => {
  mocks.fetchBuildById.mockResolvedValueOnce({ success: true, build: saved({ user_id: 2 }) });
  const first = open('/builds/8/edit');
  expect(await screen.findByRole('link', { name: 'Make your own version' })).toHaveAttribute('href', '/builds/new?from=8');
  expect(screen.queryByRole('textbox', { name: /Title/ })).toBeNull();
  first.unmount();
  mocks.fetchBuildById.mockResolvedValueOnce({ success: false, error: 'Busy' }).mockResolvedValue({ success: true, build: saved() });
  open('/builds/8/edit');
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('textbox', { name: /Title/ })).toHaveValue('Old title');
});

it('starts a new build from an example, reading the weapon and weight from the kind of item', async () => {
  const piece = (slot_id, item_type, item_name) => ({ slot_id, set_name: "Order's Wrath", item_type, item_name, armor_weight: null, weapon_type: null, trait_name: 'Infused', enchantment: 'Crusher' });
  mocks.fetchBuildById.mockResolvedValue({ success: true, build: saved({ user_id: null, is_curated: 1, items: [piece(0, 'Medium Armor', 'Hat'), piece(4, 'Two-Handed Greatsword', 'Blade'), piece(12, 'Destruction Staff', 'Order Ice Staff')] }) });
  open('/builds/new?from=3');
  expect(await screen.findByText(/^Started from Old title\./)).toBeVisible();
  expect([field('Head weight').value, field('Front bar weapon').value, field('Back bar weapon').value]).toEqual(['Medium', 'Greatsword', 'Ice Staff']);
  expect(screen.getByRole('textbox', { name: 'Notes' })).toHaveValue('');
  await waitFor(() => expect(screen.getByLabelText('Address')).toHaveTextContent(/^\/builds\/new$/));
  expect(window.confirm).not.toHaveBeenCalled();
});

it('can try again when the build to start from does not load, but not when it is gone', async () => {
  mocks.fetchBuildById.mockResolvedValueOnce({ success: false, error: 'Offline' }).mockResolvedValue({ success: true, build: saved() });
  open('/builds/new?from=8');
  expect(await screen.findByText(/^Couldn’t load that build/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/^Started from Old title\./)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  cleanup();
  localStorage.clear();
  mocks.fetchBuildById.mockResolvedValue({ success: false, error: 'Build not found.' });
  open('/builds/new?from=8');
  expect(await screen.findByText('That build was deleted.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('asks before replacing an unfinished build', async () => {
  window.confirm.mockReturnValue(false);
  localStorage.setItem('eso-build-draft', JSON.stringify({ title: 'Mine', pieces: {} }));
  mocks.fetchBuildById.mockResolvedValue({ success: true, build: saved() });
  open('/builds/new?from=8');
  await waitFor(() => expect(window.confirm).toHaveBeenCalled());
  expect(screen.getByRole('textbox', { name: /Title/ })).toHaveValue('Mine');
});

it('only offers a slot the sets that have a piece for it', async () => {
  const offered = async slot => {
    await userEvent.click(screen.getByRole('button', { name: `Choose a set for ${slot}` }));
    await within(screen.getByRole('dialog')).findByRole('button', { name: /Deadly Strike/ });
    const names = within(screen.getByRole('dialog')).getAllByRole('listitem').map(row => row.querySelector('b').textContent);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    return names.filter(name => !["Order's Wrath", 'Deadly Strike'].includes(name));
  };
  open();
  expect([await offered('Head'), await offered('Feet'), await offered('Necklace'), await offered('Ring 2'), await offered('Front bar'), await offered('Front bar, off hand')])
    .toEqual([['Zaan'], [], [], ['Pale Ring'], ['Long Shot'], []]);
  await userEvent.click(screen.getByRole('button', { name: 'Choose a set for Feet' }));
  expect([...field('Kind').options].map(option => option.textContent)).toEqual(['Any', 'Can be bought', 'Crafted or overland']);
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  await choose('Back bar', 'Long Shot');
  expect([...field('Back bar weapon').options].map(option => option.value)).toEqual(['Bow']);
});

it('points out a piece an older build has that doesn’t exist', async () => {
  const old = saved();
  old.items[1].set_name = 'Zaan';
  mocks.fetchBuildById.mockResolvedValue({ success: true, build: old });
  open('/builds/8/edit');
  expect(await screen.findByText('This set has no piece here')).toBeVisible();
  expect(screen.getByRole('button', { name: /^Chest, ?Zaan ?This set has no piece here.*change set$/ })).toHaveTextContent('This set has no piece here');
});

it('gives a shield the traits and enchantments of armor', async () => {
  open();
  await choose('Chest', "Order's Wrath");
  fireEvent.change(field('Chest trait'), { target: { value: 'Sturdy' } });
  await choose('Front bar, off hand', "Order's Wrath");
  expect([field('Front bar, off hand trait').value, screen.getByLabelText('Front bar, off hand enchantment').value]).toEqual(['Precise', 'Flame Damage']);
  fireEvent.change(field('Front bar, off hand weapon'), { target: { value: 'Shield' } });
  expect([field('Front bar, off hand trait').value, screen.getByLabelText('Front bar, off hand enchantment').value]).toEqual(['Sturdy', 'Max Magicka']);
  expect([...field('Front bar, off hand trait').options].map(option => option.value)).not.toContain('Precise');
  // More armor still follows the armor, weight included.
  fireEvent.change(field('Chest weight'), { target: { value: 'Heavy' } });
  await choose('Legs', "Order's Wrath");
  expect([field('Legs weight').value, field('Legs trait').value]).toEqual(['Heavy', 'Sturdy']);
  // A weapon after it takes nothing over from the shield.
  await choose('Front bar', "Order's Wrath");
  expect(field('Front bar trait')).toHaveValue('Precise');
  fireEvent.change(field('Front bar trait'), { target: { value: 'Charged' } });
  fireEvent.change(field('Front bar, off hand weapon'), { target: { value: 'Dagger' } });
  expect(field('Front bar, off hand trait')).toHaveValue('Charged');
});
