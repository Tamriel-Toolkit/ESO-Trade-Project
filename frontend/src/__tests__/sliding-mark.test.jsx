import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import CategoryTabs from '../components/CategoryTabs';

const tabs = value => <CategoryTabs categories={['Weapons', 'Jewelry']} value={value} onChange={() => {}} />;
beforeEach(() => {
  Element.prototype.animate = vi.fn();
  const place = { '': 0, Weapons: 100, Jewelry: 200 };
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function () { return place[this.textContent] ?? 0; });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
});
afterEach(() => { delete Element.prototype.animate; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('slides the line from the last choice to the new one, and not when the page opens', () => {
  const { rerender } = render(tabs('Weapons'));
  expect(Element.prototype.animate).not.toHaveBeenCalled();
  rerender(tabs('Jewelry'));
  expect(Element.prototype.animate.mock.contexts[0]).toHaveTextContent('Jewelry');
  expect(Element.prototype.animate.mock.calls[0]).toEqual([[{ transform: 'translateX(-100px) scaleX(1)' }, { transform: 'none' }], expect.objectContaining({ pseudoElement: '::after' })]);
});

it('stays still for people who asked for less motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { rerender } = render(tabs('Weapons'));
  rerender(tabs('Jewelry'));
  expect(Element.prototype.animate).not.toHaveBeenCalled();
});
