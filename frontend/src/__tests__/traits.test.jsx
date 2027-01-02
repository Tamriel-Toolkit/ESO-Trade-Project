import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { ItemText } from '../components/MarketOffer';
import { TRAIT_NAMES, traitEffect } from '../lib/traits';

it('tells the two Nirnhoned traits apart and describes every trait', () => {
  expect(traitEffect('Nirnhoned', 26)).toBe('More damage with this weapon');
  expect(traitEffect('Nirnhoned', 25)).toBe('More resistance');
  TRAIT_NAMES.forEach((name, id) => { if (name) expect(traitEffect(name, id), name).not.toBe(''); });
});

it('uses the game’s own text only for the trait the listing has', () => {
  const text = (trait_id, trait_name) => {
    const view = render(<MemoryRouter><ItemText item={{ trait_id, trait_name, item_metadata: { trait_id: 3, trait_description: 'Precise text.' } }} /></MemoryRouter>);
    const found = Boolean(screen.queryByText('Precise text.'));
    view.unmount();
    return found;
  };
  expect(text(3, 'Precise')).toBe(true);
  expect(text(7, 'Sharpened')).toBe(false);
});
