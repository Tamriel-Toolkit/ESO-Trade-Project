import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useRegroup } from '../hooks/useRegroup';

function List() {
  const [rows, setRows] = useState(['a', 'b', 'c']);
  const [list, remember] = useRegroup();
  return <><ul ref={list}>{rows.map(row => <li key={row} data-row={row}>{row}</li>)}</ul>
    <button onClick={() => { remember(); setRows(['c', 'a', 'd']); }}>Regroup</button>
    <button onClick={() => setRows(['d', 'c', 'a'])}>Refresh</button></>;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete Element.prototype.animate; });

const setUp = calm => {
  const moves = [];
  Element.prototype.animate = function (frames) { moves.push([this.textContent, frames[0].transform ?? 'new']); };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return { top: [...(this.parentElement?.children || [])].indexOf(this) * 10 };
  });
  vi.stubGlobal('matchMedia', () => ({ matches: calm }));
  render(<List />);
  return moves;
};

it('slides rows to their new places and fades in new ones', () => {
  const moves = setUp(false);
  fireEvent.click(screen.getByRole('button', { name: 'Regroup' }));
  expect(moves).toEqual([['c', 'translateY(20px)'], ['a', 'translateY(-10px)'], ['d', 'new']]);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' })); // Nobody asked for this change.
  expect(moves).toHaveLength(3);
});

it('keeps still for people who ask for less motion', () => {
  const moves = setUp(true);
  fireEvent.click(screen.getByRole('button', { name: 'Regroup' }));
  expect(moves).toEqual([]);
});
