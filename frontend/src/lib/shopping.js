// Turns the offers found for each missing piece into a list of traders to visit.

const trader = listing => JSON.stringify([listing.guild_name || '', listing.location || '']);

/** Offers worth using for a slot: only the right trait when anyone sells it. */
function usable(slot) {
  const right = slot.listings.filter(listing => listing.trait_matches);
  return right.length ? right : slot.listings;
}

/** The slots without the listings someone found sold. */
export const withoutGone = (slots, gone) => (gone?.size ? slots.map(slot => ({ ...slot, listings: slot.listings.filter(({ id }) => !gone.has(id)) })) : slots);

/** Bought pieces keep the listing they were bought as, whatever the trip is planned by, and it is gone for the others. */
export function asBought(slots, bought, paid) {
  const own = new Map(), taken = new Map();
  for (const { slot_id, listings } of slots) {
    const listing = bought.has(slot_id) && listings.find(({ id, active_stacks }) => paid.has(id) && (taken.get(id) || 0) < (active_stacks || 1));
    if (!listing) continue;
    own.set(slot_id, [listing]);
    taken.set(listing.id, (taken.get(listing.id) || 0) + 1);
  }
  return own.size ? slots.map(slot => ({ ...slot, listings: own.get(slot.slot_id) || slot.listings.filter(({ id, active_stacks }) => (taken.get(id) || 0) < (active_stacks || 1)) })) : slots;
}

/** What one trader can sell: each group of slots that share listings, and the price of every part of it. */
function stall(pieces) {
  const groups = [];
  for (const piece of pieces) {
    const shared = groups.filter(group => group.some(other => other.listings.some(({ id }) => piece.listings.some(listing => listing.id === id))));
    for (const group of shared) groups.splice(groups.indexOf(group), 1);
    groups.push([...shared.flat(), piece]);
  }
  return groups.map(group => {
    const parts = [];
    for (let chosen = 1; chosen < 1 << group.length; chosen++) {
      const sold = new Map(), part = { mask: 0, price: 0, picks: [] };
      for (const [index, { bit, listings }] of group.entries()) {
        if (!(chosen & 1 << index)) continue;
        const listing = listings.find(({ id, active_stacks }) => (sold.get(id) || 0) < (active_stacks || 1));
        if (!listing) { part.mask = 0; break; }
        sold.set(listing.id, (sold.get(listing.id) || 0) + 1);
        part.mask |= bit;
        part.price += listing.price;
        part.picks.push([bit, listing]);
      }
      if (part.mask) parts.push(part);
    }
    return parts;
  });
}

const count = mask => { let bits = 0; for (let rest = mask; rest; rest &= rest - 1) bits++; return bits; };
const STOP = 1e13; // One stop less always beats a lower price.

/**
 * The fewest traders that sell every piece, and the cheapest of those trips.
 * For every combination of pieces it keeps the best trip so far, and tries each trader once.
 */
function fewestStops(slots) {
  const sellers = new Map();
  for (const [index, slot] of slots.entries()) {
    for (const listing of usable(slot)) {
      const key = trader(listing);
      const pieces = sellers.get(key) || sellers.set(key, new Map()).get(key);
      if (!pieces.has(index)) pieces.set(index, { bit: 1 << index, listings: [] });
      pieces.get(index).listings.push(listing);
    }
  }
  const stalls = [...sellers.values()].map(pieces => stall([...pieces.values()]));
  // A trader with nothing that another one doesn't have for the same or less is never worth a stop.
  const prices = stalls.map(groups => groups.every(parts => parts.length === 1) && new Map(groups.map(([part]) => [part.mask, part.price])));
  const beats = (a, b) => prices[a] && prices[b] && [...prices[b]].every(([bit, price]) => prices[a].get(bit) <= price);
  const worth = stalls.filter((_, b) => !stalls.some((_, a) => a !== b && beats(a, b) && (a < b || !beats(b, a))));

  const size = 1 << slots.length;
  const best = new Float64Array(size).fill(Infinity);
  best[0] = 0;
  const visits = worth.map(groups => {
    let trip = best.map(price => price + STOP), bags = new Uint16Array(size);
    for (const parts of groups) {
      const before = trip.slice(), carried = bags.slice();
      for (const { mask, price } of parts) {
        for (let pieces = mask; pieces < size; pieces = pieces + 1 | mask) {
          const total = before[pieces ^ mask] + price;
          if (total < trip[pieces]) { trip[pieces] = total; bags[pieces] = carried[pieces ^ mask] | mask; }
        }
      }
    }
    for (let pieces = 0; pieces < size; pieces++) {
      if (trip[pieces] < best[pieces]) best[pieces] = trip[pieces];
      else bags[pieces] = 0;
    }
    return bags;
  });

  let pieces = 0;
  for (let other = 1; other < size; other++) {
    if (best[other] < Infinity && (count(other) - count(pieces) || best[pieces] - best[other]) > 0) pieces = other;
  }
  const picks = [];
  for (let index = worth.length - 1; index >= 0; index--) {
    const bag = visits[index][pieces];
    for (const parts of bag ? worth[index] : []) {
      const reach = parts.reduce((mask, part) => mask | part.mask, 0);
      const part = parts.find(({ mask }) => mask === (bag & reach));
      for (const [bit, listing] of part?.picks || []) picks.push([slots[Math.log2(bit)], listing]);
    }
    pieces ^= bag;
  }
  return picks;
}

/** Keeps traders in the same zone together, and those in the same town next to each other. Takes the order of the first one in each. */
function byPlace(stops) {
  const zone = ({ location }) => location?.split(', ').at(-1);
  const grouped = (list, place) => {
    const groups = new Map();
    for (const stop of list) {
      const name = place(stop) || stop.key;
      groups.set(name, [...(groups.get(name) || []), stop]);
    }
    return [...groups.values()];
  };
  return grouped(stops, zone).flatMap(near => grouped(near, ({ location }) => location)).flat();
}

/**
 * `slots` are the pieces still needed, each with its cheapest offers first.
 * "cheapest" takes the best offer for each piece. "fewest" visits as few traders
 * as possible, and takes the cheapest of those trips.
 */
export function planShopping(slots, mode = 'cheapest') {
  const used = new Map(); // Two rings need two listings, not the same one twice.
  const inStock = listing => (used.get(listing.id) || 0) < (listing.active_stacks || 1);
  const chosen = new Map();
  const take = (slot, listing) => {
    used.set(listing.id, (used.get(listing.id) || 0) + 1);
    chosen.set(slot, listing);
  };
  const wanted = slots.filter(slot => slot.is_tradeable && slot.listings.length);

  if (mode === 'fewest') for (const [slot, listing] of fewestStops(wanted)) take(slot, listing);
  for (const slot of wanted) {
    const listing = !chosen.has(slot) && slot.listings.find(inStock);
    if (listing) take(slot, listing);
  }

  const stops = new Map();
  for (const slot of wanted) {
    const listing = chosen.get(slot);
    if (!listing) continue;
    const key = trader(listing);
    if (!stops.has(key)) stops.set(key, { key, guild: listing.guild_name, location: listing.location, pieces: [], total: 0 });
    const stop = stops.get(key);
    stop.pieces.push({ slot, listing });
    stop.total += listing.price;
  }
  const list = byPlace([...stops.values()].sort((a, b) => b.pieces.length - a.pieces.length || b.total - a.total));
  return {
    stops: list,
    picks: new Map([...chosen].map(([slot, listing]) => [slot.slot_id, listing])),
    total: list.reduce((sum, stop) => sum + stop.total, 0),
    notListed: slots.filter(slot => slot.is_tradeable && !chosen.has(slot)),
    notSold: slots.filter(slot => !slot.is_tradeable),
  };
}

/** An amount as people type it: 250000, 250,000, 250k or 1.5m. Returns null when there is no amount. */
export function parseGold(text) {
  const [, number, unit] = text.trim().toLowerCase().match(/^(\d[\d.,\s]*)([km]?)$/) || [];
  if (!number) return null;
  const digits = number.replace(/[.,\s](?=\d{3}(\D|$))/g, '').replace(',', '.').replace(/[\s.]+$/, '');
  const value = Math.floor(Number(digits) * ({ k: 1e3, m: 1e6 }[unit] || 1));
  return value > 0 ? value : null;
}

/** The same trip with the most pieces that fit in `gold`. Bought pieces stay and count first. The others go to `later`, cheapest first. */
export function withinGold(plan, gold, bought = new Set()) {
  if (!gold) return { ...plan, later: [] };
  const isBought = ({ slot }) => bought.has(slot.slot_id);
  let left = gold;
  const later = new Set();
  for (const piece of plan.stops.flatMap(stop => stop.pieces).sort((a, b) => isBought(b) - isBought(a) || a.listing.price - b.listing.price)) {
    if (isBought(piece) || piece.listing.price <= left) left -= piece.listing.price;
    else later.add(piece);
  }
  const stops = plan.stops.map(stop => ({ ...stop, pieces: stop.pieces.filter(piece => !later.has(piece)) })).filter(stop => stop.pieces.length)
    .map(stop => ({ ...stop, total: stop.pieces.reduce((sum, { listing }) => sum + listing.price, 0) }));
  return { ...plan, stops, later: [...later], total: stops.reduce((sum, stop) => sum + stop.total, 0),
    picks: new Map(stops.flatMap(stop => stop.pieces.map(({ slot, listing }) => [slot.slot_id, listing]))) };
}

/** What the gear list says about each piece still needed: its cheapest price, "None listed" or "Not sold". */
export function pieceOffers(slots, gone) {
  slots = withoutGone(slots, gone);
  const { picks } = planShopping(slots);
  return new Map(slots.map(slot => [slot.slot_id, !slot.is_tradeable ? { text: 'Not sold' }
    : picks.has(slot.slot_id) ? { price: picks.get(slot.slot_id).price, otherTrait: !picks.get(slot.slot_id).trait_matches } : { text: 'None listed' }]));
}

/** Pieces nobody can sell, by where they come from, the place with the most pieces first. */
export function bySource(slots) {
  const places = new Map();
  for (const slot of slots) {
    const place = slot.source_location || 'Dungeon, trial or arena';
    places.set(place, [...(places.get(place) || []), slot]);
  }
  return [...places].sort((a, b) => b[1].length - a[1].length);
}

/** The list as plain text, for a notes app or a message to a friend. */
export function shoppingText(title, plan, bought = new Set(), extras = []) {
  const lines = plan.stops.map(stop => {
    const pieces = stop.pieces.filter(({ slot }) => !bought.has(slot.slot_id));
    return pieces.length && [`${[stop.guild, stop.location].filter(Boolean).join(', ') || 'Unknown trader'}`,
      ...pieces.map(({ listing }) => `- ${[listing.item_name, listing.trait_name].filter(Boolean).join(', ')}: ${Math.round(listing.price).toLocaleString()}g`)].join('\n');
  }).filter(Boolean);
  const rest = extras.map(([heading, rows = []]) => [heading, rows.filter(({ offer }) => offer).map(({ name, offer }) => `- ${name}: ${Math.round(offer.price).toLocaleString()}g, ${[offer.guild_name, offer.location].filter(Boolean).join(', ') || 'Unknown trader'}`)]);
  return [title, ...lines, ...rest.map(([heading, listed]) => listed.length && [heading, ...listed].join('\n'))].filter(Boolean).join('\n\n');
}

/** The glyphs for the pieces still wanted, without the slots that were left out. */
export const glyphsFor = (glyphs, skipped) => glyphs.map(glyph => ({ ...glyph, slots: glyph.slots.filter(id => !skipped.has(id)) })).filter(glyph => glyph.slots.length);

/** The materials for worn pieces and for the listings picked, as one list. `toAdd` says what each material raises a piece to. */
export function materialsFor(worn, toAdd, picks) {
  const rows = new Map(worn.map(row => [row.name, row]));
  for (const { slots, quality, ...row } of toAdd) {
    const low = slots.filter(id => picks.get(id)?.quality < quality);
    if (low.length) rows.set(row.name, { ...row, slots: [...(rows.get(row.name)?.slots || []), ...low] });
  }
  return [...rows.values()];
}
