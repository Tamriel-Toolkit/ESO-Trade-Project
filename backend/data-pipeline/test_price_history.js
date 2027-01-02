const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');
const { closestWords, distance } = require('../close_names');

const now = () => Math.floor(Date.now() / 1000);
const DAY = 86400;

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata)
        VALUES (123456, 'Price Test Sword', 'Weapons', 'Sword', 4, '{}')`);
    const { upload } = await signIn(base, { user_id: 1 });
    let uid = 1000;
    const listing = (price, extra = {}) => ({
        uid: String(++uid), guild_id: '88', game_item_id: 123456, item_name: 'Price Test Sword', seller_name: `@Seller${uid}`,
        total_price: price, quantity: 1, guild_name: 'Price Guild', location: 'Test City', level: 50, quality: 4, trait_id: 3,
        observed_at: now(), time_remaining: DAY, ...extra,
    });
    const send = async (observations, purchases = []) => {
        const response = await fetch(`${base}/api/market/upload-scans`, {
            method: 'POST', headers: upload,
            body: JSON.stringify({ lifecycle_version: 1, server: 'NA', observations, purchases }),
        });
        assert.equal(response.status, 200, await response.clone().text());
    };
    const market = async (extra = '') => (await fetch(`${base}/api/market/listings?server=NA&search=Price+Test&limit=100${extra}`).then(r => r.json())).listings;
    const history = () => query(sandbox.dbPath, 'SELECT * FROM listing_price_history ORDER BY uid');
    return { sandbox, base, listing, send, market, history };
}

test('one extreme listing does not turn ordinary prices into deals', async t => {
    const { listing, send, market } = await fixture(t);
    await send([...Array.from({ length: 9 }, () => listing(10000)), listing(2000000)]);
    const rows = await market();
    for (const row of rows) {
        assert.equal(row.typical_price, 10000);
        assert.deepEqual([row.typical_low_price, row.typical_high_price, row.price_sample_count], [10000, 10000, 9]);
    }
    assert.equal(rows.find(row => row.price === 10000).value_index, 1);
    assert.equal((await market('&min_value_index=1.2')).length, 0);
});

test('a rating needs five samples of the same quality, trait and level', async t => {
    const { listing, send, market } = await fixture(t);
    await send([100, 110, 120, 200].map(price => listing(price)));
    await send([listing(50, { quality: 5 }), listing(50, { trait_id: 4 }), listing(50, { level: 10 })]);
    let rows = await market();
    assert.ok(rows.every(row => row.typical_price === null && row.value_index === null));
    assert.equal(rows.find(row => row.price === 100).price_sample_count, 4);
    assert.equal((await market('&min_value_index=0.1')).length, 0);
    await send([listing(60)]);
    rows = await market('&min_value_index=1.2');
    assert.deepEqual(rows.map(row => [row.price, row.typical_price, row.price_sample_count]), [[60, 110, 5]]);
    assert.equal((await market('&sort=value_index'))[0].price, 60);
});

test('history keeps each listing once, without names, after expiry, purchase and purge', async t => {
    const { sandbox, base, listing, send, market, history } = await fixture(t);
    const first = listing(300, { quantity: 3, observed_at: now() - 60 });
    const old = listing(90, { observed_at: now() - 40 * DAY });
    const ended = listing(95, { observed_at: now() - 2 * DAY, time_remaining: 10 });
    await send([first, old, ended]);
    await send([{ ...first, observed_at: now() }]);
    await send([], [{ uid: first.uid, guild_id: '88', purchased_at: now() }]);
    assert.equal((await fetch(`${base}/api/market/listings/purge-expired`, { method: 'POST', headers: { 'X-ESO-CSRF': '1' } })).status, 200);
    assert.deepEqual(await market(), []);
    const rows = await history();
    assert.deepEqual(rows.map(row => [row.uid, row.unit_price, row.quantity, row.observed_at]),
        [[first.uid, 100, 3, first.observed_at], [old.uid, 90, 1, old.observed_at], [ended.uid, 95, 1, ended.observed_at]]);
    assert.ok(!Object.keys(rows[0]).some(key => /seller|guild|name/.test(key)));

    // Stored listings seed an empty history when an existing database is upgraded.
    await send([listing(70)]);
    await sandbox.stop();
    for (const table of ['listing_price_history', 'listing_price_stats']) await query(sandbox.dbPath, `DELETE FROM ${table}`);
    for (const undo of ['DROP INDEX characters_native', 'DROP INDEX characters_user', 'ALTER TABLE characters DROP COLUMN game_account_id', 'ALTER TABLE characters DROP COLUMN native_id',
        'ALTER TABLE characters DROP COLUMN hidden_at', 'DROP TABLE game_accounts', 'DROP TRIGGER reports_follow_builds', 'DROP TRIGGER reports_follow_requests', 'DROP TABLE reports', 'DROP TABLE moderation_log',
        'ALTER TABLE users DROP COLUMN suspended_at', 'DROP TABLE account_links', 'ALTER TABLE users DROP COLUMN email_verified_at', 'DROP TABLE _schema_migrations']) await query(sandbox.dbPath, undo);
    await sandbox.start();
    assert.deepEqual((await history()).map(row => row.unit_price), [70]);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT sample_count, median_price FROM listing_price_stats'), [{ sample_count: 1, median_price: 70 }]);
});

test('typical prices cover 90 days and are recalculated daily', async t => {
    const { sandbox, base, listing, send } = await fixture(t);
    const stats = () => query(sandbox.dbPath, 'SELECT median_price, sample_count FROM listing_price_stats');
    await send([...[10, 20, 30, 40].map(price => listing(price)), listing(35, { observed_at: now() - 91 * DAY })]);
    assert.deepEqual(await stats(), [{ median_price: 25, sample_count: 4 }]);
    const purge = () => fetch(`${base}/api/market/listings/purge-expired`, { method: 'POST', headers: { 'X-ESO-CSRF': '1' } });
    await query(sandbox.dbPath, 'UPDATE listing_price_history SET observed_at = observed_at - ? WHERE unit_price = 40', [91 * DAY]);
    await purge();
    assert.equal((await stats())[0].sample_count, 4);
    await query(sandbox.dbPath, 'UPDATE listing_price_stats SET refreshed_at = refreshed_at - ?', [2 * DAY]);
    await purge();
    assert.deepEqual(await stats(), [{ median_price: 20, sample_count: 3 }]);
});

test('build deals use the same typical price', async t => {
    const { sandbox, base, listing, send, market } = await fixture(t);
    await send([80, 100, 100, 100, 120].map(price => listing(price)));
    const [build] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role, author) VALUES ('Price Build', 'Templar', 'Tank', '@Test') RETURNING id`);
    await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, game_item_id, item_name, set_name, is_tradeable)
        VALUES (?, 4, 'Main Hand', 123456, 'Price Test Sword', 'Price Test', 1)`, [build.id]);
    const [deal] = (await fetch(`${base}/api/builds/${build.id}/deals`).then(r => r.json())).deals_by_slot[0].listings;
    assert.deepEqual([deal.price, deal.typical_price, deal.discount_percent], [80, 100, 20]);
    assert.equal((await market('&sort=price_asc'))[0].typical_price, deal.typical_price);
});

test('an item page gives daily prices for one quality, trait and level only', async t => {
    const { sandbox, base, listing, send } = await fixture(t);
    const midday = Math.floor(now() / DAY) * DAY - DAY / 2;
    const seen = (price, daysAgo, extra) => listing(price, { observed_at: midday - daysAgo * DAY, time_remaining: 29 * DAY, ...extra });
    await send([seen(100, 5), seen(300, 5), seen(200, 5), seen(250, 3), seen(150, 2), seen(900000, 2),
        seen(7, 5, { quality: 5 }), seen(8, 5, { trait_id: 4 }), seen(9, 5, { level: 10 })]);
    const get = async query => {
        const response = await fetch(`${base}/api/items/123456/market?${query}`);
        return { status: response.status, body: await response.json() };
    };
    const { body } = await get('server=NA');
    const date = days => new Date((midday - days * DAY) * 1000).toISOString().slice(0, 10);
    assert.deepEqual(body.history, [
        { date: date(5), lowest: 100, highest: 300, listings: 3, average: 200 },
        { date: date(3), lowest: 250, highest: 250, listings: 1, average: 250 },
        { date: date(2), lowest: 150, highest: 150, listings: 1, average: 150 },
    ]);
    assert.equal(body.ignored, 1);
    assert.equal(body.variants.length, 4);
    assert.deepEqual([body.chosen.quality, body.chosen.trait_id, body.chosen.level, body.chosen.trait_name], [4, 3, 50, 'Precise']);
    assert.ok(body.listings.length === 6 && body.listings.every(row => row.quality === 4 && row.level === 50 && row.trait_id === 3));
    assert.ok(body.listings.every((row, index) => !index || row.price >= body.listings[index - 1].price));
    assert.ok(!JSON.stringify(body).includes('@Seller'), 'no seller names');
    assert.deepEqual((await get('server=NA&quality=5')).body.history.map(day => day.average), [7]);
    assert.deepEqual((await get('server=NA&trait=3&level=10')).body.history.map(day => day.average), [9]);
    const missing = (await get('server=NA&quality=1')).body;
    assert.deepEqual([missing.chosen, missing.history, missing.variants.length], [null, [], 4]);
    assert.deepEqual((await get('server=EU')).body.variants, []);
    assert.equal((await get('server=XX')).status, 400);
    assert.equal((await get('quality=four')).status, 400);
    assert.equal((await fetch(`${base}/api/items/999999999/market`)).status, 404);

    // The same name with another trait belongs on the same page. Another set does not.
    await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata) VALUES
        (123457, 'Price Test Sword', 'Weapons', 'Sword', 4, '{"trait_id":7}'), (123458, 'Price Test Sword', 'Weapons', 'Sword', 4, '{"set":{"name":"Other"}}')`);
    await send([seen(70, 4, { game_item_id: 123457, trait_id: 0 }), seen(80, 4, { game_item_id: 123458 })]);
    const family = (await get('server=NA')).body.variants.map(row => row.game_item_id);
    assert.ok(family.includes(123457) && !family.includes(123458));
    assert.equal((await fetch(`${base}/api/items/123457/market`).then(r => r.json())).chosen.trait_name, 'Sharpened');
});

test('a set page gives the cheapest offer of each piece in each trait', async t => {
    const { sandbox, base, listing, send } = await fixture(t);
    const piece = (id, name, trait, equip) => query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata) VALUES (?, ?, 'Apparel', 'Light Armor', 5, ?)`,
        [id, name, JSON.stringify({ trait_id: trait, set: { name: "Order's Wrath" }, raw: { equip_type: equip, armor_type: 1 } })]);
    await piece(900001, 'Wrath Hat', 18, 1);
    await piece(900002, 'Wrath Hat', 13, 1);
    await piece(900003, 'Wrath Shoes', 18, 10);
    const sell = (id, price, extra) => listing(price, { game_item_id: id, item_name: 'Wrath', trait_id: 0, ...extra });
    await send([sell(900001, 500), sell(900001, 300, { quality: 5 }), sell(900002, 200), sell(900002, 20, { level: 12 }), sell(900003, 5, { level: 12 }), sell(123456, 1)]);
    const get = name => fetch(`${base}/api/sets/${encodeURIComponent(name)}/market`).then(async response => ({ status: response.status, body: await response.json() }));
    const { body } = await get("order's wrath");
    assert.equal(body.set.name, "Order's Wrath");
    const prices = Object.fromEntries(body.pieces.map(row => [row.item_name, row.offers.map(offer => [offer.trait_name, offer.price, offer.quality, offer.level])]));
    assert.deepEqual(prices, { 'Wrath Hat': [['Reinforced', 200, 4, 50], ['Divines', 300, 5, 50]], 'Wrath Shoes': [['Divines', 5, 4, 12]] }, 'level 50 gear comes before gear that is soon outgrown');
    assert.ok(body.builds.length > 0 && body.builds.every(build => build.pieces > 0));
    assert.ok(!JSON.stringify(body).includes('@Seller'));
    assert.equal((await get('No such set')).status, 404);
    assert.equal((await fetch(`${base}/api/sets/x/market?server=XX`)).status, 400);
});

test('price changes compare this week with the three weeks before', async t => {
    const { sandbox, base } = await fixture(t);
    const add = async (id, name, before, after, extra = {}) => {
        if (name) await query(sandbox.dbPath, "INSERT INTO items (game_item_id, name, category, rarity, metadata) VALUES (?, ?, 'Materials', 5, '{}')", [id, name]);
        const rows = [...before.map((price, index) => [price, 10 + index]), ...after.map((price, index) => [price, index])];
        for (const [index, [price, days]] of rows.entries()) {
            await query(sandbox.dbPath, 'INSERT INTO listing_price_history VALUES (?, ?, ?, ?, 0, 1, ?, 1, ?)', [extra.server || 'NA', `c${id}-${index}`, id, 5, price, now() - days * DAY - 60]);
        }
    };
    const five = price => Array(5).fill(price);
    await add(910001, 'Rising Ore^n', five(100), [...five(150), 90000]);
    await add(910002, 'Falling Wax', five(1000), five(500));
    await add(910003, 'Steady Oil', five(100), five(105));
    await add(910004, 'Rare Dust', five(100), [300, 300]);
    await add(910005, 'Cheap Jute', five(2), five(9));
    await add(910006, 'Other Server', five(100), five(900), { server: 'EU' });
    const answer = await fetch(`${base}/api/price-changes`);
    assert.equal(answer.headers.get('cache-control'), 'private, max-age=300', 'browsers ask again after five minutes');
    const { up, down } = await answer.json();
    assert.deepEqual(up.map(item => [item.item_name, item.was, item.price, item.change]), [['Rising Ore', 100, 150, 0.5]], 'one absurd price changes nothing');
    assert.deepEqual(down.map(item => [item.item_name, item.change, item.days.length]), [['Falling Wax', -0.5, 10]]);
    assert.ok(up[0].days.every((day, index, all) => !index || day.day > all[index - 1].day));
    assert.deepEqual((await (await fetch(`${base}/api/price-changes?server=EU`)).json()).up.map(item => item.item_name), ['Other Server']);
    const refused = await fetch(`${base}/api/price-changes?server=XX`);
    assert.deepEqual([refused.status, refused.headers.get('cache-control')], [400, null], 'a failure is not kept');
    const categories = await fetch(`${base}/api/taxonomy`);
    assert.deepEqual([categories.status, categories.headers.get('cache-control')], [200, 'private, max-age=300']);
});

test('closest names forgive a letter or two, and short words have to be right', () => {
    const names = [['mothers', 'sorrow'], ['hat', 'of', 'mothers', 'sorrow'], ['spinners', 'garments'], ['dreugh', 'king', 'slayer']];
    const closest = text => closestWords(text.split(' '), names)?.join(' ');
    assert.equal(closest('mothers sorow'), 'mothers sorrow');
    assert.equal(closest('sorow mohters'), 'sorrow mothers');
    assert.equal(closest('spiners'), 'spinners');
    assert.equal(closest('druegh'), 'dreugh');
    assert.equal(closest('cat of sorrow'), undefined);
    assert.equal(closest('mothers garmets'), undefined, 'all words have to fit one name');
    assert.equal(distance('abc', 'cba', 2), 2);
    assert.equal(distance('abcdef', 'uvwxyz', 2), Infinity);
});

test('search suggestions find sets and listed items, each item once at its lowest price', async t => {
    const { sandbox, base, listing, send } = await fixture(t);
    const item = (id, name, rarity = 5) => query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata) VALUES (?, ?, 'Apparel', 'Light Armor', ?, '{}')`, [id, name, rarity]);
    await item(910001, "Hat of the Order's Wrath^n");
    await item(910002, "Hat of the Order's Wrath^n");
    await item(910003, "Order's Wrath Gr\u00e2ce");
    await item(910004, "Order's Wrath Unlisted");
    const sell = (id, price, extra) => listing(price, { game_item_id: id, item_name: 'Hat', trait_id: 0, ...extra });
    await send([sell(910001, 500), sell(910002, 200), sell(910003, 900)]);
    const get = (q, more = '') => fetch(`${base}/api/search/suggestions?q=${encodeURIComponent(q)}${more}`).then(async response => ({ status: response.status, body: await response.json() }));
    const { body } = await get('wrath orders');
    assert.ok(body.sets.some(set => set.name === "Order's Wrath"));
    assert.deepEqual(body.items.map(row => [row.name, row.game_item_id, row.price, row.offers]),
        [["Order's Wrath Gr\u00e2ce", 910003, 900, 1], ["Hat of the Order's Wrath", 910002, 200, 2]].sort((a, b) => b[3] - a[3]));
    assert.deepEqual((await get('orders wrath')).body.items.map(row => row.game_item_id), [910003, 910002], 'names that start with the words come first');
    assert.deepEqual((await get('grace')).body.items.map(row => row.game_item_id), [910003]);
    assert.deepEqual((await get('orders wrath', '&server=EU')).body.items.map(row => row.price), [null, null]);
    const close = async q => (({ sets, items, close: near }) => [near, sets[0]?.name, items.map(row => row.game_item_id)])((await get(q)).body);
    assert.deepEqual(await close('orders wrtah'), [true, "Order's Wrath", [910003, 910002]], 'swapped letters');
    assert.deepEqual(await close('ordres wraht'), [true, "Order's Wrath", [910003, 910002]]);
    assert.deepEqual(await close('orders wrath'), [undefined, "Order's Wrath", [910003, 910002]], 'a match is never corrected');
    assert.deepEqual(await close('xqzvjk'), [undefined, undefined, []]);
    for (const short of ['', 'a', "'", '%%']) assert.deepEqual((await get(short)).body, { success: true, sets: [], items: [] });
    assert.ok(!JSON.stringify(body).includes('@Seller'));
    assert.equal((await get('ring', '&server=XX')).status, 400);
    assert.equal((await get('x'.repeat(161))).status, 400);
    assert.equal((await get('ring', '&q=again')).status, 400);
});
