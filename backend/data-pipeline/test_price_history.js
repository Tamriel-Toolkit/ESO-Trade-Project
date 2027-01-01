const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');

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
