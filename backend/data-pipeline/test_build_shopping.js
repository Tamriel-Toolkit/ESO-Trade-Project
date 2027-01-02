const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');
const { compareGear } = require('../build_gear');
const { CURATED_BUILDS } = require('../curated_builds');

const SET = "Shopper's Test";
// [id, name, set, equip type, armor type, weapon type]
const ITEMS = [
    [700001, 'Test Helmet', SET, 1, 2, 0], [700002, 'Test Hat', SET, 1, 1, 0], [700003, 'Test Guards', SET, 9, 2, 0],
    [700004, 'Test Boots', SET, 10, 2, 0], [700005, 'Test Ring', SET, 12, 0, 0], [700006, 'Test Dagger', SET, 5, 0, 11],
    [700007, 'Test Greatsword', SET, 6, 0, 4], [700008, "Shopper's Test Lookalike", 'Another Set', 1, 2, 0], [700009, 'Other Helmet', 'Another Set', 1, 2, 0],
];

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    await query(sandbox.dbPath, 'DELETE FROM guild_trader_listings');
    for (const [id, name, set, equip_type, armor_type, weapon_type] of ITEMS) {
        await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, set_name, rarity, metadata) VALUES (?, ?, 'Apparel', ?, 4, ?)`,
            [id, name, set, JSON.stringify({ raw: { equip_type, armor_type, weapon_type } })]);
    }
    const { headers } = await signIn(base, { user_id: 1 });
    let uid = 0;
    const listing = (id, total_price, trait_id, guild_name = 'Shop Guild', level = 50) => ({
        uid: String(++uid), guild_id: '88', game_item_id: id, item_name: ITEMS.find(item => item[0] === id)[1], seller_name: `@S${uid}`, total_price,
        quantity: 1, guild_name, location: 'Test City', level, quality: 4, trait_id, observed_at: Math.floor(Date.now() / 1000), time_remaining: 86400,
    });
    const post = async (path, body) => {
        const response = await fetch(base + path, { method: 'POST', headers: headers(path), body: JSON.stringify(body) });
        assert.equal(response.status, 200, await response.clone().text());
        return response.json();
    };
    const get = async path => {
        const response = await fetch(base + path, { headers: headers(path) });
        assert.equal(response.status, 200, await response.clone().text());
        return response.json();
    };
    const [build] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role) VALUES ('Shopping', 'Templar', 'Tank') RETURNING id, author`);
    for (const [slot, name, type, trait] of [
        [0, 'Head', 'Medium Armor', 'Divines'], [7, 'Legs', 'Medium Armor', 'Divines'], [8, 'Feet', 'Medium Armor', 'Divines'],
        [9, 'Ring 1', 'Ring', 'Bloodthirsty'], [11, 'Ring 2', 'Ring', 'Infused'], [4, 'Main Hand 1', 'One-Handed Dagger', 'Charged'],
    ]) {
        await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, item_type, trait_name, is_tradeable)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, [build.id, slot, name, `Test ${name}`, SET, type, trait]);
    }
    const wear = async (name, gear) => (await post('/api/characters/upload-gear', {
        character_name: name,
        gear: gear.map(([slot_id, id, trait_name]) => ({ slot_id, game_item_id: id, item_name: ITEMS.find(item => item[0] === id)[1], set_name: ITEMS.find(item => item[0] === id)[2], trait_name })),
    })).character_id;
    const sell = listings => post('/api/market/upload-scans', { lifecycle_version: 1, server: 'NA', observations: listings.map(args => listing(...args)), purchases: [] });
    const compare = async id => Object.fromEntries((await get(`/api/builds/${build.id}/diff/${id}`)).slot_diffs.map(diff => [diff.slot_name, diff.status]));
    const shop = async id => {
        const result = await get(`/api/builds/${build.id}/deals${id ? `?character_id=${id}` : ''}`);
        // What a list says a build costs is always what its own page says.
        const { costs } = await get(`/api/build-costs?ids=${build.id}${id ? `&character_id=${id}` : ''}`);
        assert.deepEqual(costs, { [build.id]: { needed: result.total_items_checked, listed: result.deals_by_slot.filter(slot => slot.cheapest_price).length, gold: result.total_estimated_gold } });
        return { ...result, slots: Object.fromEntries(result.deals_by_slot.map(slot => [slot.slot_name, slot])) };
    };
    return { sandbox, base, build, wear, sell, compare, shop };
}

test('only correct pieces are skipped; empty, wrong item and wrong trait slots are searched', async t => {
    const { sandbox, build, wear, sell, compare, shop, base } = await fixture(t);
    assert.equal(build.author, null, 'no made-up default author');
    await sell([[700001, 500, 18], [700001, 300, 13], [700002, 10, 18], [700008, 1, 18], [700003, 400, 13], [700003, 900, 18], [700004, 250, 18],
        [700005, 1000, 31], [700005, 700, 22], [700006, 800, 2], [700007, 5, 2]]);
    // Slot numbers as the game sends them: legs 8, feet 9, rings 11 and 12.
    const id = await wear('Shopper', [[0, 700009, 'Divines'], [8, 700003, 'Reinforced'], [9, 700004, 'Divines'], [11, 700005, 'Infused']]);
    assert.deepEqual(await compare(id), {
        Head: 'missing', Legs: 'trait_mismatch', Feet: 'matched', 'Ring 1': 'missing', 'Ring 2': 'matched', 'Main Hand 1': 'missing',
    });
    const { slots, total_items_checked, total_estimated_gold, different_trait_count } = await shop(id);
    assert.deepEqual(Object.keys(slots).sort(), ['Head', 'Legs', 'Main Hand 1', 'Ring 1']);
    assert.equal(total_items_checked, 4);
    // Right set and weight only; the right trait comes first even when it costs more.
    assert.deepEqual(slots.Head.listings.map(l => [l.item_name, l.price, l.trait_name, l.trait_matches]),
        [['Test Helmet', 500, 'Divines', true], ['Test Helmet', 300, 'Reinforced', false]]);
    // The wrong trait is already worn, so another wrong trait is not offered.
    assert.deepEqual(slots.Legs.listings.map(l => l.price), [900]);
    // Whether the character can change that trait itself: not known until its research is uploaded.
    assert.equal(slots.Legs.knows_trait, null);
    for (const [line, trait_id, name, status] of [['Guards', 18, 'Divines', 'UNKNOWN'], ['Breeches', 18, 'Divines', 'COMPLETED']]) {
        await query(sandbox.dbPath, 'INSERT INTO character_trait_research (character_id, crafting_type, equipment_type, trait_id, trait_name, research_status) VALUES (?, ?, ?, ?, ?, ?)', [id, 'Clothier', line, trait_id, name, status]);
    }
    assert.equal((await shop(id)).slots.Legs.knows_trait, false, 'known for light legs, not for medium ones');
    const study = completes => query(sandbox.dbPath, `UPDATE character_trait_research SET research_status = 'RESEARCHING', completes_at = datetime('now', ?) WHERE character_id = ? AND equipment_type = 'Guards'`, [completes, id]);
    await study('+1 hour');
    assert.equal((await shop(id)).slots.Legs.knows_trait, false, 'still researching');
    await study('-1 hour');
    assert.equal((await shop(id)).slots.Legs.knows_trait, true);
    assert.deepEqual(slots['Main Hand 1'].listings.map(l => l.item_name), ['Test Dagger']);
    assert.equal(slots['Ring 1'].cheapest_price, 1000);
    // What the trip planner needs: how many are for sale and how old the offer is.
    assert.equal(slots['Ring 1'].listings[0].active_stacks, 1);
    assert.ok(Math.abs(slots['Ring 1'].listings[0].seen_at - Date.now() / 1000) < 60);
    assert.equal(total_estimated_gold, 500 + 900 + 1000 + 800);
    assert.equal(different_trait_count, 0);
    assert.equal((await fetch(`${base}/api/builds/${build.id}/deals?server=X'`)).status, 400);
});

test('a trader is offered even when another one has a dozen cheaper pieces', async t => {
    const { sell, shop } = await fixture(t);
    await sell([...Array.from({ length: 14 }, (_, index) => [700001, 100 + index, 18]), ...[900, 901, 902].map(price => [700001, price, 18, 'Far Guild'])]);
    const { listings } = (await shop()).slots.Head;
    assert.deepEqual(listings.map(({ guild_name, price }) => [guild_name, price]),
        [...Array.from({ length: 12 }, (_, index) => ['Shop Guild', 100 + index]), ['Far Guild', 900], ['Far Guild', 901]]);
});

test('two rings need two listings, and a different trait is reported', async t => {
    const { sell, shop } = await fixture(t);
    await sell([[700005, 1000, 22]]);
    let result = await shop();
    assert.deepEqual([result.slots['Ring 1'].cheapest_price, result.slots['Ring 2'].cheapest_price], [1000, null]);
    assert.deepEqual([result.slots['Ring 1'].cheapest_trait, result.slots['Ring 1'].trait_matches], ['Arcane', false]);
    assert.deepEqual([result.total_estimated_gold, result.different_trait_count], [1000, 1]);
    await sell([[700005, 1200, 22]]);
    result = await shop();
    assert.deepEqual([result.slots['Ring 1'].cheapest_price, result.slots['Ring 2'].cheapest_price], [1000, 1200]);
});

test('gear matches by set, weight, weapon and trait in either slot numbering', () => {
    const piece = (slot_id, extra) => ({ slot_id, slot_name: String(slot_id), set_name: 'Perfected Test Set', trait_name: 'Divines', item_name: 'x', ...extra });
    const worn = (slot_id, extra) => ({ slot_id, set_name: 'Test Set', trait_name: 'Divines', item_name: 'y', ...extra });
    const status = (build, gear) => compareGear(build, gear).map(row => row.status);
    const legsAndFeet = [piece(7, { item_type: 'Medium Armor' }), piece(8, { item_type: 'Medium Armor' })];
    assert.deepEqual(status(legsAndFeet, [worn(8), worn(9, { set_name: 'Other' })]), ['matched', 'missing'], 'game numbering');
    assert.deepEqual(status(legsAndFeet, [worn(7), worn(8, { set_name: 'Other' })]), ['matched', 'missing'], 'older numbering');
    assert.deepEqual(status([legsAndFeet[0]], [worn(8, { armor_type: 1 })]), ['missing'], 'light instead of medium');
    const bow = [piece(12, { item_type: 'Bow' })];
    assert.deepEqual(status(bow, [worn(20, { weapon_type: 8 })]), ['matched']);
    assert.deepEqual(status(bow, [worn(20, { weapon_type: 12 })]), ['missing']);
    // A leftover row from an older upload does not hide the current piece.
    assert.deepEqual(status([legsAndFeet[0]], [worn(7, { set_name: 'Old', updated_at: '2026-01-01' }), worn(8, { equip_type: 9, updated_at: '2026-12-01' })]), ['matched']);
    assert.deepEqual(status([piece(0)], [worn(0, { set_name: 'Set' })]), ['missing'], 'part of a set name is not a match');
    assert.deepEqual(status([piece(0)], [worn(0, { trait_name: null, trait_id: 18 })]), ['matched'], 'trait known only by number');
});

test('only gear the character can use is on the shopping list', async t => {
    const { sandbox, sell, shop, wear } = await fixture(t);
    const sold = async id => (await shop(id)).slots.Head.listings.map(({ price }) => price);
    await sell([[700001, 50, 18, 'Low Guild', 20], [700001, 900, 18]]);
    assert.deepEqual(await sold(), [900], 'builds are for level 50');
    const id = await wear('Shopper', [[9, 700003, 'Infused']]);
    await query(sandbox.dbPath, 'UPDATE characters SET level = 50 WHERE id = ?', [id]);
    assert.deepEqual(await sold(id), [900]);
    await query(sandbox.dbPath, 'UPDATE characters SET level = 30 WHERE id = ?', [id]);
    assert.deepEqual(await sold(id), [50], 'level 50 gear is too high for level 30');
    await query(sandbox.dbPath, 'UPDATE characters SET level = 10 WHERE id = ?', [id]);
    assert.deepEqual(await sold(id), []);
    // Saved before the addon sent levels.
    await query(sandbox.dbPath, `INSERT INTO guild_trader_listings (game_item_id, item_name, price, total_price, quantity, guild_name, location, seller_name, server, trait_id, quality)
        VALUES (700001, 'Old', 700, 700, 1, 'Old Guild', 'Test City', '@O', 'NA', 18, 4)`);
    await query(sandbox.dbPath, 'UPDATE characters SET level = NULL WHERE id = ?', [id]);
    assert.deepEqual(await sold(id), [700, 900]);
});

test('pieces to buy come with the materials that raise them to the quality the build wants', async t => {
    const { sandbox, shop, build, wear } = await fixture(t);
    await query(sandbox.dbPath, 'UPDATE build_items SET quality = CASE slot_id WHEN 4 THEN 5 WHEN 9 THEN 4 ELSE 2 END WHERE build_id = ?', [build.id]);
    const wanted = async id => (await shop(id)).materials.map(({ name, quality, slots }) => [name, quality, slots]);
    const dagger = [['Dwarven Oil', 3, [4]], ['Grain Solvent', 4, [4]], ['Tempering Alloy', 5, [4]]];
    assert.deepEqual(await wanted(), [...dagger, ['Iridium Plating', 3, [9]], ['Zircon Plating', 4, [9]]]);
    assert.deepEqual(await wanted(await wear('Shopper', [[11, 700005, 'Bloodthirsty']])), dagger, 'a worn ring is not bought');
});

test('weapons count as worn in either hand and on either bar', () => {
    const piece = (slot_id, item_type, trait_name) => ({ slot_id, slot_name: String(slot_id), set_name: 'Test Set', item_type, trait_name, item_name: 'x' });
    const worn = (slot_id, weapon_type, trait_name) => ({ slot_id, set_name: 'Test Set', weapon_type, trait_name, item_name: 'y' });
    const result = (build, gear) => compareGear(build, gear).map(({ status, other_bar }) => status + (other_bar ? ', other bar' : ''));
    const build = [piece(4, 'Dagger', 'Charged'), piece(5, 'Dagger', 'Infused'), piece(12, 'Bow', 'Charged')];
    const [charged, infused, bow] = [[11, 'Charged'], [11, 'Infused'], [8, 'Charged']];
    assert.deepEqual(result(build, [worn(4, ...charged), worn(5, ...infused), worn(20, ...bow)]), ['matched', 'matched', 'matched']);
    assert.deepEqual(result(build, [worn(4, ...infused), worn(5, ...charged), worn(20, ...bow)]), ['matched', 'matched', 'matched'], 'hands swapped');
    assert.deepEqual(result(build, [worn(4, ...bow), worn(20, ...infused), worn(21, ...charged)]), Array(3).fill('matched, other bar'), 'bars and hands swapped');
    // One bow is one bow: it can't fill both bars.
    assert.deepEqual(result([piece(4, 'Bow', 'Charged'), piece(12, 'Bow', 'Charged')], [worn(20, ...bow)]), ['missing', 'matched']);
    assert.deepEqual(result([piece(4, 'Bow', 'Charged'), piece(0, 'Medium Armor', 'Charged')], [worn(4, 11, 'Charged')]), ['missing', 'missing'], 'another weapon type');
});

test('at level 50, gear from a lower level has to be replaced', () => {
    const build = [{ slot_id: 0, slot_name: 'Head', set_name: 'Test Set', item_type: 'Medium Armor', trait_name: 'Divines', item_name: 'x' }];
    const result = (character_level, item_link) => compareGear(build, [{ slot_id: 0, set_name: 'Test Set', trait_name: 'Divines', item_name: 'y', character_level, item_link }])[0];
    const link = level => `|H1:item:43529:308:${level}:0:0:0:0|h|h`;
    assert.deepEqual([result(50, link(42)).status, result(50, link(42)).equipped_item.outgrown], ['missing', 42]);
    for (const [level, text] of [[50, link(50)], [42, link(30)], [null, link(30)], [50, ''], [50, '|H0:item:1|h|h']]) assert.equal(result(level, text).status, 'matched', `${level} ${text}`);
});

test('a build comes with what its sets give', async t => {
    const { base } = await fixture(t);
    const { builds } = await (await fetch(`${base}/api/builds`)).json();
    const { build } = await (await fetch(`${base}/api/builds/${builds.find(row => row.is_curated).id}`)).json();
    assert.ok(build.sets.length && build.sets.every(({ bonuses }) => bonuses.length && /^\(\d+ /.test(bonuses[0])));
});

test('example builds credit nobody, including ones already saved', async t => {
    assert.ok(CURATED_BUILDS.every(build => !build.author && !build.source_url));
    const { sandbox } = await fixture(t);
    await query(sandbox.dbPath, `UPDATE builds SET author = 'Some Creator', source_url = 'https://example.com' WHERE is_curated = 1`);
    await sandbox.stop();
    await sandbox.start();
    const rows = await query(sandbox.dbPath, 'SELECT author, source_url FROM builds WHERE is_curated = 1');
    assert.equal(rows.length, 8);
    assert.ok(rows.every(row => row.author === null && row.source_url === null));
});

test('a character sees the builds it is closest to, for its class only', async t => {
    const { sandbox, base, build, wear } = await fixture(t);
    const other = async (title, name, slots) => {
        const [{ id }] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role) VALUES (?, ?, 'Tank') RETURNING id`, [title, name]);
        for (const slot of slots) await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, item_type, trait_name, is_tradeable)
            VALUES (?, ?, 'Slot', 'Piece', ?, ?, 'Divines', 1)`, [id, slot, SET, slot === 0 ? 'Medium Armor' : 'Ring']);
        return id;
    };
    const close = await other('Nearly there', 'All', [0, 9]);
    const wrongClass = await other('Other class', 'Warden', [0]);
    const empty = await other('No gear listed', 'Templar', []);
    const id = await wear('Shopper', [[0, 700001, 'Divines']]);
    await query(sandbox.dbPath, `UPDATE characters SET class = 'Templar' WHERE id = ?`, [id]);
    const { session } = await signIn(base, { user_id: 1 });
    const { total, builds } = await (await fetch(`${base}/api/characters/${id}/builds`, { headers: session })).json();
    assert.deepEqual([builds[0].id, builds[0].worn, builds[0].total, builds[0].can_buy], [close, 1, 2, 1]);
    const ids = builds.map(row => row.id);
    assert.ok(!ids.includes(wrongClass) && !ids.includes(empty));
    const shopping = await (await fetch(`${base}/api/builds/${build.id}/diff/${id}`, { headers: session })).json();
    assert.ok(total >= 2 && (!ids.includes(build.id) || builds.find(row => row.id === build.id).worn === shopping.matched_count));
});

test('the example builds cost the same in a list as on their own pages', async t => {
    const { sandbox, base, sell } = await fixture(t);
    const pieces = await query(sandbox.dbPath, `SELECT DISTINCT bi.set_name, bi.item_type, bi.slot_id FROM build_items bi JOIN builds b ON b.id = bi.build_id WHERE b.is_curated = 1 AND bi.is_tradeable = 1`);
    const equip = { 0: 1, 1: 2, 2: 3, 3: 4, 6: 8, 7: 9, 8: 10, 9: 12, 10: 12, 11: 12, 16: 13 };
    const listings = [];
    for (const [index, { set_name, item_type, slot_id }] of pieces.entries()) {
        const id = 710000 + index;
        const armor_type = { 'Light Armor': 1, 'Medium Armor': 2, 'Heavy Armor': 3 }[item_type] || 0;
        ITEMS.push([id, `Piece ${index}`, set_name]);
        // Some sets are only named in the item details, and in other capitals.
        await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, set_name, rarity, metadata) VALUES (?, ?, 'Apparel', ?, 4, ?)`,
            [id, `Piece ${index}`, index % 2 ? set_name : '', JSON.stringify({ trait_id: 18, set: { name: set_name.toUpperCase() }, raw: { equip_type: equip[slot_id] || 5, armor_type, weapon_type: 11 } })]);
        listings.push([id, 1000 + index * 7, index % 3 ? 18 : 0], [id, 400 + index * 11, 13]);
    }
    await sell(listings);
    const { builds } = await (await fetch(`${base}/api/builds?limit=25`)).json();
    const { costs } = await (await fetch(`${base}/api/build-costs?ids=${builds.map(row => row.id)}`)).json();
    assert.ok(builds.length > 5 && Object.values(costs).some(cost => cost.listed > 5));
    for (const { id, total_items } of builds.filter(row => row.total_items)) {
        const page = await (await fetch(`${base}/api/builds/${id}/deals`)).json();
        assert.deepEqual(costs[id], { needed: total_items, listed: page.deals_by_slot.filter(slot => slot.cheapest_price).length, gold: page.total_estimated_gold });
    }
    const europe = await (await fetch(`${base}/api/build-costs?ids=${builds[0].id}&server=EU`)).json();
    assert.deepEqual([europe.costs[builds[0].id].listed, europe.costs[builds[0].id].gold], [0, 0]);
});

test('costs refuse bad requests and other people\'s characters', async t => {
    const { base, build, wear } = await fixture(t);
    const status = async (search, headers) => (await fetch(`${base}/api/build-costs?${search}`, { headers })).status;
    for (const search of ['', 'ids=', 'ids=1,x', 'ids=1&ids=2', `ids=${Array(26).fill(1)}`, 'ids=1&server=XX', 'ids=1&character_id=x', 'ids=1&character_id=1&character_id=2']) {
        assert.equal(await status(search), 400, search);
    }
    const id = await wear('Shopper', [[0, 700001, 'Divines']]);
    const own = `ids=${build.id}&character_id=${id}`;
    assert.equal(await status(own), 401);
    assert.equal(await status(own, (await signIn(base, { user_id: 2 })).session), 404);
    const response = await fetch(`${base}/api/build-costs?${own}`, { headers: (await signIn(base, { user_id: 1 })).session });
    assert.deepEqual([response.status, response.headers.get('cache-control')], [200, 'private, no-store']);
    assert.deepEqual((await (await fetch(`${base}/api/build-costs?ids=999999`)).json()).costs, {});
});

test('a new build gets the right piece for every slot, or none', async t => {
    const { sandbox, base, sell } = await fixture(t);
    await query(sandbox.dbPath, `UPDATE items SET metadata = json_set(metadata, '$.set.name', set_name) WHERE game_item_id BETWEEN 700001 AND 700009`);
    const { headers } = await signIn(base, { user_id: 1 });
    const piece = (slot_id, slot_name, kind) => ({ slot_id, slot_name, set_name: SET, trait_name: 'Divines', is_tradeable: 1, ...kind });
    const response = await fetch(`${base}/api/builds`, { method: 'POST', headers: headers('/api/builds'), body: JSON.stringify({ title: 'Every slot', class: 'Templar', role: 'Tank', items: [
        piece(0, 'Head', { armor_weight: 'Light' }), piece(3, 'Shoulders', { armor_weight: 'Light' }),
        piece(11, 'Ring 2'), piece(1, 'Neck'), piece(12, 'Main Hand 2', { weapon_type: 'Greatsword' }), piece(13, 'Off Hand 2', { weapon_type: 'Dagger' }), piece(5, 'Off Hand 1', { weapon_type: 'Shield' }),
    ] }) });
    const created = await response.json();
    assert.ok(response.ok, JSON.stringify(created));
    const id = created.build_id;
    const saved = await query(sandbox.dbPath, 'SELECT item_name, game_item_id FROM build_items WHERE build_id = ? ORDER BY rowid', [id]);
    assert.deepEqual(saved.map(row => [row.item_name, row.game_item_id]), [
        ['Test Hat', 700002], [`${SET} Shoulders`, null], ['Test Ring', 700005], [`${SET} Neck`, null],
        ['Test Greatsword', 700007], ['Test Dagger', 700006], [`${SET} Shield`, null],
    ]);
    const medium = await (await fetch(`${base}/api/sets/resolve-item?set=${encodeURIComponent(SET)}&slot_id=0&weight=Medium`)).json();
    assert.deepEqual([medium.item_name, medium.game_item_id], ['Test Helmet', 700001]);
    // Nobody is sent to buy a ring for an empty neck.
    await sell([[700005, 1000, 18]]);
    const { deals_by_slot: slots } = await (await fetch(`${base}/api/builds/${id}/deals`)).json();
    assert.deepEqual(slots.filter(slot => slot.listings.length).map(slot => slot.slot_name), ['Ring 2']);
});
