import { expect, it } from 'vitest';
import { changeSoon, lastChange, mayHaveMoved } from '../lib/traders';

const at = text => Date.parse(text);

it('knows when traders last changed hands on each server', () => {
  // 29 December 2026 is a Tuesday.
  expect(new Date(lastChange('NA', at('2027-01-02T12:00Z'))).toISOString()).toBe('2026-12-29T19:00:00.000Z');
  expect(new Date(lastChange('EU', at('2027-01-02T12:00Z'))).toISOString()).toBe('2026-12-29T14:00:00.000Z');
  expect(new Date(lastChange('NA', at('2026-12-29T18:59Z'))).toISOString()).toBe('2026-12-22T19:00:00.000Z');
  expect(new Date(lastChange('NA', at('2026-12-29T19:00Z'))).toISOString()).toBe('2026-12-29T19:00:00.000Z');
});

it('doubts a place only when it was seen before the last change', () => {
  const now = at('2027-01-02T12:00Z');
  expect(mayHaveMoved(at('2026-12-29T16:00Z'), 'NA', now)).toBe(true);
  expect(mayHaveMoved(at('2026-12-29T16:00Z'), 'EU', now)).toBe(false);
  expect(mayHaveMoved(at('2026-12-30T00:00Z'), 'NA', now)).toBe(false);
  expect(mayHaveMoved(null, 'NA', now)).toBe(false);
});

it('announces the next change on the day before it', () => {
  expect(changeSoon('NA', at('2027-01-02T12:00Z'))).toBe('');
  expect(changeSoon('NA', at('2027-01-05T18:00Z'))).toMatch(/^(today|tomorrow) at /);
});
