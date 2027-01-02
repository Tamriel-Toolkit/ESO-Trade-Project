import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router-dom';
import ItemTooltip from '../components/ItemTooltip';
import { ItemSlot } from '../components/builds/GearSheet';
import { fetchSets } from '../api/api';

vi.mock('../api/api', () => ({ fetchSets: vi.fn() }));
const HAT = { item_name: 'Wrath Hat^n', set_name: "Order's Wrath", trait_name: 'Divines', quality: 4, item_icon: 'hat.png' };
const LISTED = { item_name: 'Listed Bow', item_rarity: 5, trait_id: 7, item_metadata: { set: { name: 'Shattered Fate', bonuses: ['(2 items) Adds Health'] } } };
const SETS = { success: true, sets: [{ name: "Order's Wrath Two", bonuses: ['Wrong set'] }, { name: "Order's Wrath", bonuses: ['(5 items) Adds |cffffff8|r% damage'] }] };
let under;
const tip = () => document.querySelector('.item-tooltip');
// jsdom has no layout, so each test says what lies under the mouse, top first.
const point = async (elements, pointerType = 'mouse') => {
  under = elements;
  const event = new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  await act(async () => { document.dispatchEvent(event); await new Promise(resolve => requestAnimationFrame(resolve)); });
};
const open = (...items) => {
  const view = render(<MemoryRouter><div>{items.map((item, index) => <ItemSlot key={index} item={item} />)}</div><Link to="/next">Next</Link><div className="market-overlay" /><ItemTooltip /></MemoryRouter>);
  return { ...view, slots: [...view.container.querySelectorAll('.item-slot')], link: screen.getByRole('link'), overlay: view.container.querySelector('.market-overlay') };
};
beforeEach(() => { document.elementsFromPoint = () => under; fetchSets.mockReset().mockResolvedValue(SETS); });
afterEach(() => { delete document.elementsFromPoint; });

it('shows the item under the mouse, even below a link, and asks for each set once', async () => {
  const { slots, link } = open(HAT, { ...HAT, item_name: 'Wrath Shoes' });
  await point([link, slots[0]]);
  expect(tip()).toHaveTextContent(/Wrath HatEpicDivinesStronger Mundus Stone effectSet: Order's Wrath/);
  await waitFor(() => expect(tip()).toHaveTextContent('(5 items) Adds 8% damage'));
  expect(tip()).not.toHaveTextContent('Wrong set');
  await point([slots[1]]);
  await waitFor(() => expect(tip()).toHaveTextContent(/Wrath Shoes.*Adds 8% damage/));
  expect(fetchSets).toHaveBeenCalledTimes(1);
  expect(slots.map(slot => 'pointed' in slot.dataset)).toEqual([false, true]);
  await point([]);
  expect('pointed' in slots[1].dataset).toBe(false);
});

it('puts what the character wears now beside the item', async () => {
  const { container } = render(<MemoryRouter><ItemSlot item={HAT} worn={{ item_name: 'Old Cap', quality: 2, trait_name: 'Training', outgrown: 20 }} /><ItemTooltip /></MemoryRouter>);
  await point([container.querySelector('.item-slot')]);
  const [item, worn] = document.querySelectorAll('.item-tooltip');
  expect(item).toHaveTextContent(/^Wrath HatEpic/);
  expect(worn).toHaveTextContent(/^Wearing nowOld CapFine, level 20Training/);
  await waitFor(() => expect(item).toHaveTextContent('8% damage'));
});

it('uses the bonuses a listing already has', async () => {
  const { slots } = open(LISTED);
  await point(slots);
  expect(tip()).toHaveTextContent(/Listed BowLegendarySharpenedMore armor penetrationSet: Shattered Fate\(2 items\) Adds Health/);
  expect(fetchSets).not.toHaveBeenCalled();
});

it('goes away with the mouse, Escape, scrolling, a click and a page change', async () => {
  const { slots, link } = open(LISTED);
  for (const leave of [() => point([document.body]), () => fireEvent.keyDown(document.body, { key: 'Escape' }), () => fireEvent.scroll(document), () => userEvent.click(link)]) {
    await point(slots);
    expect(tip()).not.toBeNull();
    await leave();
    expect(tip()).toBeNull();
  }
});

it('stays away on touch, behind an open window, and for art without an item', async () => {
  const { slots, overlay } = open(LISTED, null, { item_icon: 'ring.png', quality: 5 });
  await point([slots[0]], 'touch');
  expect(tip()).toBeNull();
  await point([overlay, slots[0]]);
  expect(tip()).toBeNull();
  await point([slots[1], slots[2]]);
  expect(tip()).toBeNull();
});

it('still shows the item when its set can’t be loaded, and tries again next time', async () => {
  fetchSets.mockResolvedValueOnce({ success: false });
  const item = { ...HAT, set_name: 'Perfected Late Set' };
  const { slots } = open(item);
  await point(slots);
  expect(tip()).toHaveTextContent('Set: Perfected Late Set');
  await point([]);
  fetchSets.mockResolvedValue({ success: true, sets: [{ name: 'Late Set', bonuses: ['Found it'] }] });
  await point(slots);
  await waitFor(() => expect(tip()).toHaveTextContent('Found it'));
});
