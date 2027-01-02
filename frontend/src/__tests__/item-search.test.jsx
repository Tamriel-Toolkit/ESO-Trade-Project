import React, { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import ItemSearch from '../components/ItemSearch';
import { fetchSearchSuggestions } from '../api/api';

vi.mock('../api/api', () => ({ fetchSearchSuggestions: vi.fn() }));
const FOUND = { success: true,
  sets: [{ name: 'Ring of the Pale Order', icon_url: 'pale.png', is_tradeable: 0 }, { name: "Order's Wrath", icon_url: 'axe.png', is_tradeable: 1 }],
  items: [{ name: "Ring of the Order's Wrath", game_item_id: 12, icon_url: 'ring.png', quality: 5, price: 10703, offers: 3 }, { name: 'Order Hat', game_item_id: 13, icon_url: 'hat.png', quality: 4, price: null, offers: 0 }] };
const submitted = vi.fn();
function Page(props) {
  const [value, setValue] = useState('');
  const { pathname, search } = useLocation();
  return <><form onSubmit={event => { event.preventDefault(); submitted(value); }}><ItemSearch aria-label="Item" value={value} onChange={setValue} server="NA" {...props} /></form><output aria-label="Address">{pathname + search}</output></>;
}
const open = props => render(<MemoryRouter><Page {...props} /></MemoryRouter>);
const box = () => screen.getByRole('combobox');
beforeEach(() => { submitted.mockReset(); fetchSearchSuggestions.mockReset().mockResolvedValue(FOUND); });

it('suggests what can be bought first, with prices', async () => {
  open();
  await userEvent.type(box(), 'order');
  const options = await screen.findAllByRole('option');
  expect(options.map(option => option.textContent)).toEqual(["Order's WrathSet", expect.stringMatching(/^Ring of the Order's Wrathfrom 10,703/), 'Order HatNone for sale', 'Ring of the Pale OrderSet, can’t be bought']);
  expect(options[1]).toHaveAttribute('href', '/items/12?server=NA');
  expect(options[3]).toHaveAttribute('href', '/sets/Ring%20of%20the%20Pale%20Order');
  expect(screen.getByText('4 suggestions')).toHaveRole('status');
  expect(fetchSearchSuggestions).toHaveBeenLastCalledWith('order', 'NA');
});

it('works with the keyboard alone', async () => {
  open();
  const user = userEvent.setup();
  await user.type(box(), 'order');
  const options = await screen.findAllByRole('option');
  await user.keyboard('{ArrowUp}');
  expect(box()).toHaveAttribute('aria-activedescendant', options[3].id);
  await user.keyboard('{ArrowDown}');
  expect(box()).not.toHaveAttribute('aria-activedescendant');
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('option', { selected: true })).toBe(options[0]);
  await user.keyboard('{Enter}');
  expect(screen.getByLabelText('Address')).toHaveTextContent("/sets/Order's%20Wrath");
  expect(submitted).not.toHaveBeenCalled();
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('still searches on Enter, and Escape closes the list but keeps the words', async () => {
  open();
  const user = userEvent.setup();
  await user.type(box(), 'order');
  await screen.findAllByRole('option');
  await user.keyboard('{Escape}');
  expect(box()).toHaveValue('order');
  expect(box()).toHaveAttribute('aria-expanded', 'false');
  await user.type(box(), 's{Enter}');
  expect(submitted).toHaveBeenCalledWith('orders');
});

it('ignores a late answer to earlier words', async () => {
  vi.useFakeTimers();
  try {
    const answers = [];
    fetchSearchSuggestions.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
    open();
    fireEvent.change(box(), { target: { value: 'order' } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    fireEvent.change(box(), { target: { value: 'order hat' } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    await act(async () => answers[1]({ success: true, sets: [], items: [FOUND.items[1]] }));
    await act(async () => answers[0](FOUND));
    expect(screen.getAllByRole('option')).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});

it('stays quiet when suggestions fail, for one letter, and where there are no prices', async () => {
  fetchSearchSuggestions.mockRejectedValue(new Error('offline'));
  const { unmount } = open();
  await userEvent.type(box(), 'o');
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(fetchSearchSuggestions).not.toHaveBeenCalled();
  await userEvent.type(box(), 'rder');
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(fetchSearchSuggestions).toHaveBeenCalledTimes(1);
  expect(box()).toHaveAttribute('aria-expanded', 'false');
  unmount();
  open({ suggest: false });
  await userEvent.type(box(), 'order');
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(fetchSearchSuggestions).toHaveBeenCalledTimes(1);
});
