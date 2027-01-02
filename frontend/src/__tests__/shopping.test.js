import { describe, expect, it } from 'vitest';
import { asBought, bySource, materialsFor, parseGold, pieceOffers, planShopping, shoppingText, withinGold } from '../lib/shopping';

const offer = (id, price, location, changes) => ({ id, price, location, guild_name: 'Guild', item_name: `Item ${id}`, trait_name: 'Divines', trait_matches: true, active_stacks: 1, ...changes });
const slot = (slot_id, ...listings) => ({ slot_id, slot_name: `Slot ${slot_id}`, is_tradeable: 1, listings });
const route = plan => plan.stops.map(stop => [stop.location, stop.pieces.map(({ listing }) => listing.id), stop.total]);

describe('planShopping', () => {
  it('takes the best offer for each piece and groups them by trader', () => {
    const plan = planShopping([slot(0, offer(1, 10, 'A'), offer(2, 20, 'B')), slot(1, offer(3, 5, 'B')), slot(2, offer(4, 7, 'A')), slot(3), { ...slot(4), is_tradeable: 0 }]);
    expect(route(plan)).toEqual([['A', [1, 4], 17], ['B', [3], 5]]);
    expect(plan.total).toBe(22);
    expect(plan.notListed.map(({ slot_id }) => slot_id)).toEqual([3]);
    expect(plan.notSold.map(({ slot_id }) => slot_id)).toEqual([4]);
  });

  it('keeps traders in one town and one zone together', () => {
    const at = (id, location, guild_name) => slot(id, offer(id, 10, location, { guild_name }));
    const plan = planShopping([at(1, 'Mournhold, Deshaan', 'A'), at(2, 'Mournhold, Deshaan', 'A'), at(3, 'Mournhold, Deshaan', 'A'), at(4, 'Alinor, Summerset', 'B'), at(5, 'Alinor, Summerset', 'B'),
      at(6, 'Narsis, Deshaan', 'C'), at(7, 'Narsis, Deshaan', 'C'), at(8, 'Mournhold, Deshaan', 'D'), at(9, null, 'E'), at(10, null, 'F')]);
    expect(plan.stops.map(({ location, guild }) => [location, guild])).toEqual([['Mournhold, Deshaan', 'A'], ['Mournhold, Deshaan', 'D'], ['Narsis, Deshaan', 'C'], ['Alinor, Summerset', 'B'], [null, 'E'], [null, 'F']]);
  });

  it('keeps a bought piece at the trader and price it was bought for', () => {
    const slots = [slot(1, offer(1, 10, 'A'), offer(2, 20, 'B')), slot(2, offer(3, 30, 'B')), slot(3, offer(1, 10, 'A'), offer(4, 15, 'A'))];
    const bought = asBought(slots, new Set([1]), new Set([1]));
    expect(route(planShopping(bought, 'fewest'))).toEqual([['A', [1, 4], 25], ['B', [3], 30]]);
    // Also when a piece further up the list would take the same listing.
    expect(route(planShopping(asBought(slots, new Set([3]), new Set([1]))))).toEqual([['B', [2, 3], 50], ['A', [1], 10]]);
    expect(asBought(slots, new Set([1]), new Set())).toEqual(slots);
  });

  it('visits fewer traders when asked, but never takes a wrong trait to save a stop', () => {
    const slots = [slot(0, offer(1, 10, 'A'), offer(2, 20, 'B')), slot(1, offer(3, 5, 'B')), slot(2, offer(4, 7, 'C'), offer(5, 1, 'B', { trait_matches: false }))];
    expect(planShopping(slots).stops).toHaveLength(3);
    expect(route(planShopping(slots, 'fewest'))).toEqual([['B', [2, 3], 25], ['C', [4], 7]]);
  });

  it('finds the shortest trip, even when the trader with the most pieces is not on it', () => {
    const at = (id, ...places) => slot(id, ...[...places].map((place, index) => offer(id * 10 + index, 10 + index, place)));
    const slots = [at(1, 'A', 'B'), at(2, 'A', 'B'), at(3, 'A', 'C'), at(4, 'A', 'C'), at(5, 'B'), at(6, 'C')];
    expect(route(planShopping(slots, 'fewest')).map(([place, pieces]) => [place, pieces.length])).toEqual([['B', 3], ['C', 3]]);
  });

  it('takes the cheapest of the shortest trips, with the same pieces at other traders', () => {
    // Every way to buy it all, for small made-up markets, to compare with.
    const shortest = slots => {
      let best = [Infinity, Infinity];
      const visit = (index, used, places, total) => {
        if (index === slots.length) { if (places.size < best[0] || (places.size === best[0] && total < best[1])) best = [places.size, total]; return; }
        for (const listing of slots[index].listings) if (!used.has(listing.id)) visit(index + 1, new Set([...used, listing.id]), new Set([...places, listing.location]), total + listing.price);
      };
      visit(0, new Set(), new Set(), 0);
      return best;
    };
    let seed = 7;
    const random = max => (seed = seed * 16807 % 2147483647) % max;
    for (let round = 0; round < 60; round++) {
      let id = 1;
      const listings = () => Array.from({ length: 2 + random(3) }, () => offer(id++, 1 + random(50), 'ABCDEF'[random(6)])).sort((a, b) => a.price - b.price);
      const rings = listings(); // Both ring slots want the same listings.
      const slots = [slot(1, ...listings()), slot(2, ...listings()), slot(3, ...listings()), slot(9, ...rings), slot(11, ...rings.map(ring => ({ ...ring })))];
      const plan = planShopping(slots, 'fewest');
      expect([plan.stops.length, plan.total]).toEqual(shortest(slots));
    }
  });

  it.each(['cheapest', 'fewest'])('never sells one listing twice (%s)', mode => {
    const ring = offer(1, 10, 'A'), other = offer(2, 30, 'B');
    expect(planShopping([slot(9, ring, other), slot(11, ring, other)], mode).total).toBe(40);
    expect(planShopping([slot(9, ring), slot(11, ring)], mode).notListed).toHaveLength(1);
    expect(planShopping([slot(9, ring), slot(11, { ...ring })], mode).notListed).toHaveLength(1);
    const pair = { ...ring, active_stacks: 2 };
    expect(route(planShopping([slot(9, pair), slot(11, pair)], mode))).toEqual([['A', [1, 1], 20]]);
  });

  it('says what each piece costs, and never offers one listing for two slots', () => {
    const ring = offer(1, 10, 'A');
    expect([...pieceOffers([slot(9, ring), slot(11, ring), slot(5, offer(3, 7, 'A', { trait_matches: false })), slot(3), { ...slot(0, offer(2, 5, 'A')), is_tradeable: 0 }])])
      .toEqual([[9, { price: 10, otherTrait: false }], [11, { text: 'None listed' }], [5, { price: 7, otherTrait: true }], [3, { text: 'None listed' }], [0, { text: 'Not sold' }]]);
  });

  it('groups what nobody can sell by where it comes from', () => {
    const from = (slot_id, source_location) => ({ ...slot(slot_id), source_location });
    expect(bySource([from(0, 'Dungeon'), from(1, 'Trial'), from(2, 'Trial'), from(3)]).map(([place, pieces]) => [place, pieces.map(({ slot_id }) => slot_id)]))
      .toEqual([['Trial', [1, 2]], ['Dungeon', [0]], ['Dungeon, trial or arena', [3]]]);
  });

  it('asks for the materials each picked listing needs, beside those for worn pieces', () => {
    const picks = new Map([[0, { quality: 4 }], [1, { quality: 3 }], [2, { quality: 5 }]]);
    const toAdd = [{ name: 'Grain Solvent', quality: 4, slots: [0, 1, 2, 3], offer: null }, { name: 'Tempering Alloy', quality: 5, slots: [0, 1, 2, 3], offer: null }, { name: 'Rosin', quality: 5, slots: [3], offer: null }];
    expect(materialsFor([{ name: 'Tempering Alloy', slots: [7], offer: null }], toAdd, picks))
      .toEqual([{ name: 'Tempering Alloy', slots: [7, 0, 1], offer: null }, { name: 'Grain Solvent', slots: [1], offer: null }]);
  });

  it('buys the most pieces a sum of gold allows, and keeps what is already bought', () => {
    const plan = planShopping([slot(0, offer(1, 50, 'A')), slot(1, offer(2, 10, 'B')), slot(2, offer(3, 30, 'A')), slot(3, offer(4, 20, 'C'))]);
    const first = withinGold(plan, 60);
    expect(route(first)).toEqual([['A', [3], 30], ['C', [4], 20], ['B', [2], 10]]);
    expect([first.total, first.later.map(({ listing }) => listing.id), [...first.picks.keys()].sort()]).toEqual([60, [1], [1, 2, 3]]);
    expect(route(withinGold(plan, 60, new Set([0])))).toEqual([['A', [1], 50], ['B', [2], 10]]);
    expect(withinGold(plan, 5).stops).toEqual([]);
    expect(withinGold(plan, null)).toEqual({ ...plan, later: [] });
  });

  it('reads gold the way people type it', () => {
    expect(['250000', '250,000', '250.000', '250 000', '250k', '1.5m', '1,5 M', '1,250,000', '2k'].map(parseGold)).toEqual([250000, 250000, 250000, 250000, 250000, 1500000, 1500000, 1250000, 2000]);
    expect(['', 'abc', '0', '-5', '12x'].map(parseGold)).toEqual([null, null, null, null, null]);
  });

  it('copies what is still to be bought', () => {
    const plan = planShopping([slot(0, offer(1, 1500, 'A')), slot(1, offer(2, 5, 'B'))]);
    expect(shoppingText('My build', plan, new Set([1]))).toBe('My build\n\nGuild, A\n- Item 1, Divines: 1,500g');
    const glyphs = [{ name: 'Glyph of Health', offer: { price: 900, guild_name: 'Guild', location: 'B' } }, { name: 'Glyph of Stamina', offer: null }];
    expect(shoppingText('My build', { stops: [] }, new Set(), [['Enchantments', glyphs], ['Materials', undefined]])).toBe('My build\n\nEnchantments\n- Glyph of Health: 900g, Guild, B');
  });
});
