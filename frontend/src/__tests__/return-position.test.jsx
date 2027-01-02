import React from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useReturnPosition } from '../hooks/useReturnPosition';

function List({ ready }) {
  const remember = useReturnPosition(ready);
  return ['one', 'two'].map(id => <button key={id} id={id} onClick={() => remember(id)}>{id}</button>);
}
const page = ready => <MemoryRouter><List ready={ready} /></MemoryRouter>;

it('keeps a position saved while the list is still loading for the next visit', () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const first = render(page(false));
  fireEvent.click(screen.getByText('two'));
  first.rerender(page(true));
  expect(scrollTo).not.toHaveBeenCalled();
  first.unmount();
  const second = render(page(true));
  expect(screen.getByText('two')).toHaveFocus();
  expect(scrollTo).toHaveBeenCalledTimes(1);
  second.unmount();
  render(page(true));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  scrollTo.mockRestore();
});
