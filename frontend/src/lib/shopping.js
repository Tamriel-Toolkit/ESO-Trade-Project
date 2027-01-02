// Turns the offers found for each missing piece into a list of traders to visit.

const trader = listing => JSON.stringify([listing.guild_name || '', listing.location || '']);

/** Offers worth using for a slot: only the right trait when anyone sells it. */
function usable(slot) {
  const right = slot.listings.filter(listing => listing.trait_matches);
  return right.length ? right : slot.listings;
}

/**
 * `slots` are the pieces still needed, each with its cheapest offers first.
 * "cheapest" takes the best offer for each piece. "fewest" visits the trader
 * with the most pieces first, and the cheaper one when two have as many.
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

  if (mode === 'fewest') {
    for (;;) {
      const stops = new Map();
      for (const slot of wanted) {
        if (chosen.has(slot)) continue;
        const seen = new Set();
        for (const listing of usable(slot)) {
          const key = trader(listing);
          const stop = stops.get(key) || { pieces: [], price: 0, used: new Map() };
          const taken = (used.get(listing.id) || 0) + (stop.used.get(listing.id) || 0);
          if (seen.has(key) || taken >= (listing.active_stacks || 1)) continue;
          seen.add(key);
          stop.pieces.push([slot, listing]);
          stop.price += listing.price;
          stop.used.set(listing.id, (stop.used.get(listing.id) || 0) + 1);
          stops.set(key, stop);
        }
      }
      const best = [...stops.values()].sort((a, b) => b.pieces.length - a.pieces.length || a.price - b.price)[0];
      if (!best) break;
      for (const [slot, listing] of best.pieces) take(slot, listing);
    }
  }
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
  const list = [...stops.values()].sort((a, b) => b.pieces.length - a.pieces.length || b.total - a.total);
  return {
    stops: list,
    picks: new Map([...chosen].map(([slot, listing]) => [slot.slot_id, listing])),
    total: list.reduce((sum, stop) => sum + stop.total, 0),
    notListed: slots.filter(slot => slot.is_tradeable && !chosen.has(slot)),
    notSold: slots.filter(slot => !slot.is_tradeable),
  };
}

/** What the gear list says about each piece still needed: its cheapest price, "None listed" or "Not sold". */
export function pieceOffers(slots) {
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
