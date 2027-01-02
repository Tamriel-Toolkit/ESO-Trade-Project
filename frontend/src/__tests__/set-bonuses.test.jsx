import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { SetBonuses } from '../components/builds/SetBonuses';
import { parseBonus } from '../lib/gear';

const piece = (slot_id, set_name) => ({ slot_id, set_name, item_type: 'Light Armor' });
const items = [piece(0, 'Fury'), piece(2, 'Fury'), piece(3, 'Fury'), piece(6, 'Calm')];
const sets = [{ name: 'Fury', bonuses: ['(2 items) Adds Health', '(3 items) Adds Damage', '(3 perfected items) Adds More', '(5 items) Out of reach'] }, { name: 'Calm', bonuses: [] }];
const show = has => render(<MemoryRouter><SetBonuses items={items} sets={sets} has={has} onMark={vi.fn()} /></MemoryRouter>);
const row = name => screen.getByText(name, { selector: '.set-bonus-name' }).closest('li');

it('fills a mark per piece, and says what the next ones give', () => {
  const { rerender } = show(new Set([0, 2]));
  expect(row('Fury')).toHaveTextContent('2 of 3');
  expect(row('Fury').querySelectorAll('.set-pips .is-on')).toHaveLength(2);
  expect(within(row('Fury')).getByText('1 more:').parentElement).toHaveTextContent('1 more: Adds Damage');
  expect([...row('Fury').querySelectorAll('ol li')].map(line => [line.textContent, line.className])).toEqual([
    ['2 pieces, active: Adds Health', 'is-on'], ['3 pieces, not active yet: Adds Damage', ''], ['3 pieces: Perfected Adds More', '']]);
  expect(row('Calm')).toHaveTextContent('0 of 1');

  rerender(<MemoryRouter><SetBonuses items={items} sets={sets} has={new Set([0, 2, 3])} onMark={vi.fn()} /></MemoryRouter>);
  expect(row('Fury')).toHaveClass('is-complete');
  expect(screen.queryByText(/more:/)).toBeNull();
});

it('only lists the sets when there is nothing to compare', () => {
  show(null);
  expect(row('Fury')).toHaveTextContent('3 pieces');
  expect(row('Calm')).toHaveTextContent('1 piece');
  expect(screen.queryByText(/more:/)).toBeNull();
  expect(screen.getAllByRole('link', { hidden: true })[0]).toHaveAttribute('href', '/sets/Fury');
});

it('reads the parts of a bonus', () => {
  expect(parseBonus('(5 perfected items) Adds Health\nand more')).toEqual({ pieces: 5, perfected: true, gives: 'Adds Health\nand more' });
  expect(parseBonus('Adds Health')).toBeNull();
});
