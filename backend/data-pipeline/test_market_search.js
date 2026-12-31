const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { searchWords } = require('../marketplace_filters');

const now = () => Math.floor(Date.now() / 1000);

async function fixture(t, names) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    await query(sandbox.dbPath, 'DELETE FROM guild_trader_listings');
    for (const [index, name] of names.entries()) {
        await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata)
            VALUES (?, ?, 'Apparel', 'Light Armor', 4, '{"trait_id": 18}')`, [800000 + index, name]);
    }
    const { token } = await fetch(`${base}/api/dev/bypass-login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: 1 }),
    }).then(r => r.json());
    const offer = (uid, index, extra = {}) => ({
        uid: String(uid), guild_id: '88', game_item_id: 800000 + index, item_name: names[index], seller_name: '@Seller', total_price: 100,
        quantity: 1, guild_name: 'Search Guild', location: 'Test City', level: 50, quality: 4, trait_id: 3, observed_at: now(), time_remaining: 86400, ...extra,
    });
    const send = async (observations, purchases = []) => {
        const response = await fetch(`${base}/api/market/upload-scans`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ lifecycle_version: 1, server: 'NA', observations, purchases }),
        });
        assert.equal(response.status, 200, await response.clone().text());
    };
    const get = async params => {
        const response = await fetch(`${base}/api/market/listings?${new URLSearchParams({ server: 'NA', limit: '100', ...params })}`);
        assert.equal(response.status, 200, await response.clone().text());
        return response.json();
    };
    const find = async search => (await get({ search })).listings.map(row => row.item_name).sort();
    return { sandbox, base, offer, send, get, find };
}

test('search ignores case, apostrophes, accents, punctuation and word order', async t => {
    const names = ["Robe of a Mother's Sorrow", 'Dreugh Wax', 'Coup De Grâce Ring', 'Tide-Born Feathers', 'Iron Cuirass'];
    const { offer, send, find, base } = await fixture(t, names);
    await send(names.map((_, index) => offer(index + 1, index)));
    for (const search of ["mothers sorrow", "MOTHER'S SORROW", 'mother\u2019s robe', 'sorrow, mothers']) {
        assert.deepEqual(await find(search), [names[0]], search);
    }
    assert.deepEqual(await find('wax dreugh'), [names[1]]);
    assert.deepEqual(await find('grace ring'), [names[2]]);
    assert.deepEqual(await find('Grâce'), [names[2]]);
    assert.deepEqual(await find('feathers tide born'), [names[3]]);
    assert.deepEqual(await find('dreugh sorrow'), []);
    assert.deepEqual(await find("100% _ '--"), []);
    assert.deepEqual(await find('???'), []);
    const catalog = await fetch(`${base}/api/items?search=sorrow%20mothers`).then(r => r.json());
    assert.ok((catalog.items || catalog.data || []).some(item => item.name === names[0]), 'item search uses the same rule');
    assert.deepEqual(searchWords("  Order's   Wrath (light) "), ['Orders', 'Wrath', 'light']);
});

test('a listing is found by its own name as soon as it is imported or renamed', async t => {
    const { offer, send, find } = await fixture(t, ['Iron Cuirass']);
    assert.deepEqual(await find('rubedite'), []);
    await send([offer(1, 0, { item_name: 'rubedite cuirass' })]);
    assert.deepEqual(await find('cuirass rubedite'), ['rubedite cuirass']);
    await send([offer(1, 0, { item_name: 'Voidstone Cuirass', observed_at: now() + 1 })]);
    assert.deepEqual(await find('voidstone'), ['Voidstone Cuirass']);
});

test('search returns the same offers as the shared active listings view', async t => {
    const { sandbox, offer, send, get } = await fixture(t, ['First Item', 'Second Item', 'Third Item']);
    let uid = 0;
    await send([
        offer(++uid, 0), offer(++uid, 0), offer(++uid, 0, { time_remaining: 1000 }), // One offer of three stacks.
        offer(++uid, 0, { seller_name: '@Other' }), offer(++uid, 0, { guild_id: '89' }), offer(++uid, 1, { quantity: 3 }),
        offer(++uid, 1, { trait_id: 0 }), offer(++uid, 2, { time_remaining: 0 }), offer(++uid, 2, { observed_at: now() - 31 * 86400, time_remaining: null }),
        offer(++uid, 2, { time_remaining: null }), offer(++uid, 2, { total_price: 900 }),
    ], [{ uid: String(uid), guild_id: '88', purchased_at: now() }]);
    for (const [seller, expires] of [['@Legacy', '+1 day'], ['@Seller', '+1 day']]) {
        await query(sandbox.dbPath, `INSERT INTO guild_trader_listings
            (game_item_id, server, item_name, guild_name, seller_name, price, total_price, quantity, level, quality, trait_id, location, discovered_at, expires_at)
            VALUES (800000, 'NA', 'Legacy Name', 'Search Guild', ?, 100, 100, 1, 50, 4, 3, 'Old Town', datetime('now', '-1 day'), datetime('now', ?))`, [seller, expires]);
    }
    const expected = await query(sandbox.dbPath, `SELECT id, game_item_id, seller_name, guild_name, location, price, total_price, quantity,
        active_stacks, level, quality, expires_at, discovered_at FROM guild_trader_active_listings WHERE server = 'NA' ORDER BY id`);
    const result = await get({});
    const pick = ({ listing_id, game_item_id, seller_name, guild_name, location, price, total_price, quantity, active_stacks, level, quality, expires_at, discovered_at }) =>
        ({ id: listing_id, game_item_id, seller_name, guild_name, location, price, total_price, quantity, active_stacks, level, quality, expires_at, discovered_at });
    assert.equal(result.total, expected.length);
    assert.equal(expected.length, 7);
    assert.deepEqual(result.listings.map(pick).sort((a, b) => a.id - b.id), expected);
    assert.equal(result.listings.find(row => row.seller_name === '@Legacy').item_name, 'Legacy Name');
    // A listing without a trait uses the one from the catalog, for filtering and sorting too.
    assert.deepEqual((await get({ trait: 'Divines' })).listings.map(row => [row.game_item_id, row.trait_id]), [[800001, 18]]);
    assert.equal((await get({ sort: 'trait_desc' })).listings[0].trait_id, 18);
    // Every sort pages through all offers exactly once.
    for (const sort of ['newest', 'price_asc', 'stack_desc', 'value_index', 'rarity_desc', 'trait_asc']) {
        const ids = [];
        for (let offset = 0; offset < 8; offset += 2) ids.push(...(await get({ sort, limit: '2', offset: String(offset) })).listings.map(row => row.listing_id));
        assert.deepEqual([...ids].sort((a, b) => a - b), expected.map(row => row.id), sort);
    }
});

test('build and request lists search the same way, sort predictably and reject bad input', async t => {
    const { sandbox, base } = await fixture(t, []);
    const list = async path => {
        const response = await fetch(base + path);
        assert.equal(response.status, 200, await response.clone().text());
        return response.json();
    };
    for (const title of ['Beta plan', 'alpha plan', 'Gamma plan']) {
        const [build] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role, author, is_curated, created_at)
            VALUES (?, 'Templar', 'Healer', '@Lister', 0, '2030-01-01 00:00:00') RETURNING id`, [title]);
        for (const slot of [2, 6]) await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name)
            VALUES (?, ?, 'Slot', 'Piece', 'Lister''s Secret')`, [build.id, slot]);
    }
    const titles = async params => (await list(`/api/builds?${params}`)).builds.map(build => build.title);
    assert.deepEqual(await titles('search=secret%20listers&sort=title'), ['alpha plan', 'Beta plan', 'Gamma plan']);
    assert.deepEqual(await titles('search=listers%20gamma'), ['Gamma plan'], 'words may match different fields');
    const pages = await Promise.all([0, 1, 2].map(offset => titles(`search=lister&sort=newest&limit=1&offset=${offset}`)));
    assert.deepEqual(pages.flat(), ['Gamma plan', 'alpha plan', 'Beta plan'], 'equal dates are ordered by ID');
    assert.equal((await list('/api/builds?is_curated=0')).total, 3);
    for (const bad of ['sort=popular', 'is_curated=2', 'search=a&search=b', 'offset=-1']) {
        assert.equal((await fetch(`${base}/api/builds?${bad}`)).status, 400, bad);
    }
    await query(sandbox.dbPath, `INSERT INTO trade_requests (user_id, request_type, server, buyer_display_handle, game_item_id, item_name, set_name, offered_gold_price, status, expires_at)
        VALUES (1, 'WTB', 'NA', '@Lister', 1, 'Lister''s Robe', 'Hidden Set', 10, 'OPEN', datetime('now', '+1 day'))`);
    assert.equal((await list('/api/requests?search=robe%20listers%20hidden')).total, 1);
    assert.equal((await list('/api/requests?search=robe%20missing')).total, 0);
});
