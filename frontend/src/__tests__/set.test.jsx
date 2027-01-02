import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SetPage from '../pages/SetPage';

const api = vi.hoisted(() => ({ fetchSetMarket: vi.fn(), fetchSearchSuggestions: vi.fn(async () => ({ success: true, sets: [{ name: 'Test Set', is_tradeable: 1 }], items: [], close: true })) }));
vi.mock('../api/api', () => api);
vi.mock('../components/ui/navbar', () => ({ default: () => <nav /> }));
vi.mock('../components/theme-provider', () => ({ useTheme: () => ({ serverLocation: 'NA' }) }));

const offer = (trait_name, price, changes) => ({ game_item_id: 50, trait_id: 18, trait_name, price, quality: 4, level: 50, location: 'Vivec City', ...changes });
const piece = (item_name, type, offers = []) => ({ game_item_id: 9, item_name, item_rarity: 5, armor_type: 0, weapon_type: 0, ...type, offers });
const answer = (changes, set) => ({ success: true, set: { name: 'Test Set', category: 'Overland', source: 'Some zone', is_tradeable: 1, bonuses: ['(2 items) Adds Health'], ...set },
  pieces: [
    piece('Test Shoes', { equip_type: 10, armor_type: 1 }, [offer('Reinforced', 100, { trait_id: 13 }), offer('Divines', 900)]),
    piece('Test Hat', { equip_type: 1, armor_type: 1 }), piece('Test Ring', { equip_type: 12 }, [offer('Arcane', 50, { trait_id: 22, level: 20 })]),
    piece('Test Bow', { equip_type: 6, weapon_type: 8 }),
  ], builds: [{ id: 3, title: 'Healer', class: 'All', role: 'Healer', pieces: 5 }], ...changes });
const open = (path = '/sets/Test%20Set') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/sets/:setName" element={<SetPage />} /></Routes></MemoryRouter>);
const section = name => within(screen.getByRole('heading', { name }).closest('section'));

beforeEach(() => { api.fetchSetMarket.mockReset().mockResolvedValue(answer()); });

it('groups the pieces as worn and links each to its cheapest offer', async () => {
  open();
  expect(screen.getByRole('status')).toHaveTextContent('Loading set…');
  expect(document.querySelector('.placeholder-page')).toHaveAttribute('aria-hidden', 'true');
  expect(await screen.findByRole('heading', { name: 'Test Set', level: 1 })).toBeVisible();
  expect(document.querySelector('.placeholder-page')).toBeNull();
  const armor = section('Light armor').getAllByRole('listitem');
  expect(armor.map(row => row.textContent)).toEqual([expect.stringMatching(/^Head.*Not listed$/), expect.stringMatching(/^Feet.*Epic100gReinforcedVivec City$/)]);
  expect(within(armor[1]).getByRole('link')).toHaveAttribute('href', '/items/50?server=NA&quality=4&trait=13&level=50');
  expect(within(armor[0]).getByRole('link')).toHaveAttribute('href', '/items/9?server=NA');
  expect(section('Jewelry').getByText('Arcane, level 20')).toBeVisible();
  expect(section('Weapons').getByRole('link')).toHaveTextContent('Bow');
  expect(screen.getByRole('status')).toHaveTextContent('2 of 4 pieces for sale');
  expect(within(screen.getByRole('list', { name: 'Set bonuses' })).getByRole('listitem')).toHaveTextContent('2 items: Adds Health');
  expect(screen.getByRole('link', { name: 'Healer' })).toHaveAttribute('href', '/builds/3');
});

it('shows only prices for the chosen trait', async () => {
  open();
  fireEvent.change(await screen.findByRole('combobox', { name: 'Trait' }), { target: { value: 'Divines' } });
  expect(screen.getByRole('status')).toHaveTextContent('1 of 4 pieces for sale with Divines');
  expect(screen.getByText('900')).toBeVisible();
  expect(section('Jewelry').getByText('Not listed')).toBeVisible();
  fireEvent.change(screen.getByRole('combobox', { name: 'Server' }), { target: { value: 'EU' } });
  await waitFor(() => expect(api.fetchSetMarket).toHaveBeenLastCalledWith('Test Set', 'EU'));
});

it('says a set can be bought and where it comes from, and hides the choices when no pieces are known', async () => {
  api.fetchSetMarket.mockResolvedValue(answer({ pieces: [] }, { category: 'Monster' }));
  open();
  expect(await screen.findByText('Monster set. Can be bought. Some zone')).toBeVisible();
  expect(screen.getByText('No pieces of this set are known yet.')).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
});

it('says when a set can’t be bought, isn’t known or didn’t load', async () => {
  api.fetchSetMarket.mockResolvedValueOnce(answer({}, { is_tradeable: 0 }));
  const first = open();
  expect(await screen.findByText('Can’t be bought. Comes from: Some zone')).toBeVisible();
  expect(screen.queryByText('Not listed')).not.toBeInTheDocument();
  first.unmount();
  api.fetchSetMarket.mockResolvedValueOnce({ success: false, error: 'Set not found.' });
  const second = open('/sets/Tset');
  expect(await screen.findByRole('heading', { name: 'No set with that name' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Item or set name' })).toHaveValue('Tset');
  expect(await screen.findByRole('link', { name: 'Test Set' })).toHaveAttribute('href', '/sets/Test%20Set');
  second.unmount();
  api.fetchSetMarket.mockResolvedValueOnce({ success: false, error: 'Offline' });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Test Set' })).toBeVisible();
});
