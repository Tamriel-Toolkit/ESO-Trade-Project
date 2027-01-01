const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createSandbox, createSanitizedEnv, query} = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const now = () => Math.floor(Date.now() / 1000);
const observation = (uid, overrides = {}) => ({
    uid, guild_id: '88', game_item_id: 123456, item_name: 'Lifecycle Test Sword',
    seller_name: '@TestSeller', total_price: 744, quantity: 200, guild_name: 'Test Guild',
    location: 'Test City', level: 50, quality: 4, trait_id: 3, observed_at: now(), time_remaining: 86400,
    ...overrides,
});

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const port = await sandbox.start();
    const base = `http://127.0.0.1:${port}`;
    await query(sandbox.dbPath, 'DELETE FROM guild_trader_listings');
    await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata)
        VALUES (123456, 'Lifecycle Test Sword', 'Weapons', 'Sword', 4, '{}')`);
    const account = await signIn(base, {user_id: 1});
    const upload = async (body, secret = account.secret) => {
        const response = await fetch(base + '/api/market/upload-scans', {
            method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + secret},
            body: JSON.stringify(body),
        });
        return {status: response.status, body: await response.json()};
    };
    const send = (observations = [], purchases = [], server = 'NA') => upload({lifecycle_version: 1, server, observations, purchases});
    const listings = async () => (await fetch(base + '/api/market/listings?server=NA&trait=Precise&search=Lifecycle').then(r => r.json())).listings;
    return {sandbox, base, secret: account.secret, session: account.session, upload, send, listings};
}

test('individual Id64s remain distinct through repeat, filter and chunk uploads; exact price survives', async t => {
    const {send, listings, sandbox} = await fixture(t);
    const first = observation('9007199254740993');
    const second = observation('9007199254740994');
    assert.equal((await send([first])).status, 200);
    assert.equal((await send([second])).status, 200);
    await send([first, first]); // Duplicate callback and replay.
    const rows = await listings();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].active_stacks, 2);
    assert.equal(rows[0].total_price, 744);
    assert.equal(rows[0].price, 3.72);
    assert.equal(rows[0].trait_name, 'Precise');
    assert.equal((await query(sandbox.dbPath, 'SELECT uid FROM native_listing_observations')).length, 2);
});

test('confirmed purchase removes one stack once and prevents old/new replays resurrecting it', async t => {
    const {send, listings, sandbox} = await fixture(t);
    await send([observation('101'), observation('102')]);
    const purchase = {uid: '101', guild_id: '88', purchased_at: now()};
    assert.equal((await send([], [purchase])).status, 200); // No listings or character required.
    await send([], [purchase]);
    await send([observation('101', {observed_at: now() + 1})]);
    assert.equal((await listings())[0].active_stacks, 1);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM native_listing_tombstones')).length, 1);
    await send([observation('103')]); // Genuine relisting: different UID.
    assert.equal((await listings())[0].active_stacks, 2);
    // Purchase arriving before the scan also suppresses delayed observations.
    await send([], [{uid: '104', guild_id: '88', purchased_at: now()}]);
    await send([observation('104')]);
    assert.equal((await listings())[0].active_stacks, 2);
});

test('failed batch rolls back all records; UID scopes and precision are validated; auth is mandatory', async t => {
    const {upload, send, sandbox} = await fixture(t);
    assert.equal((await upload({lifecycle_version: 1, server: 'NA', observations: [observation('101')]}, 'invalid')).status, 401);
    assert.equal((await upload({lifecycle_version: 1, server: 'NA', observations: [null]})).status, 400);
    for (const overrides of [{uid: 9007199254740993}, {uid: '0'}, {uid: '18446744073709551616'},
        {quantity: 0}, {total_price: 1.5}, {observed_at: now() + 600}, {time_remaining: -1}]) {
        assert.equal((await send([observation('101', overrides)])).status, 400);
    }
    assert.equal((await send([observation('101'), observation('102', {game_item_id: 2147483647})])).status, 409);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations')).length, 0);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM native_listing_groups')).length, 0);
    assert.equal((await send([observation('101')], [{uid: '101', guild_id: '99', purchased_at: now()}])).status, 400);
    await send([observation('101')]);
    assert.equal((await send([observation('101', {quantity: 1})])).status, 400);
    assert.equal((await send([observation('201'), observation('201', {total_price: 999})])).status, 400);
    assert.equal((await send([], [{uid: '101', guild_id: '99', purchased_at: now()}])).status, 400);
    assert.equal((await send([], [{uid: '101', guild_id: '99', purchased_at: now()}], 'EU')).status, 200);
    assert.equal((await query(sandbox.dbPath, "SELECT * FROM native_listing_observations WHERE server = 'NA'")).length, 1);
});

test('one bad record is refused by position while the rest of the batch is stored', async t => {
    const {send, sandbox} = await fixture(t);
    assert.equal((await send([observation('101')])).status, 200);
    const result = await send([
        observation('102'), observation('103', {quality: 26580}), observation('104', {time_remaining: 2592026}),
        observation('101', {quantity: 1}), observation('105'), observation('105', {total_price: 1}),
    ], [{uid: '102', guild_id: '99', purchased_at: now()}, {uid: '106', guild_id: '88', purchased_at: now()}]);
    assert.equal(result.status, 200);
    assert.equal(result.body.accepted, 2);
    assert.deepEqual(result.body.rejected.map(r => `${r.kind}:${r.index}`).sort(),
        ['observation:0', 'observation:1', 'observation:3', 'observation:4', 'observation:5', 'purchase:0']);
    const stored = await query(sandbox.dbPath, 'SELECT uid, quantity, observed_at, expires_at FROM native_listing_observations ORDER BY uid');
    assert.deepEqual(stored.map(r => r.uid), ['101', '104']);
    assert.equal(stored[0].quantity, 200);
    assert.equal(stored[1].expires_at - stored[1].observed_at, 2592000);
    const none = await send([observation('107', {quality: 6})]);
    assert.equal(none.status, 400);
    assert.deepEqual(none.body.rejected, [{kind: 'observation', index: 0, error: 'Invalid quality.'}]);
});

test('actual observation/remaining time controls expiry; delayed uploads never reset freshness', async t => {
    const {send, listings, sandbox} = await fixture(t);
    const captured = now() - 3600;
    await send([observation('101', {observed_at: captured, time_remaining: 3700})]);
    let [row] = await query(sandbox.dbPath, 'SELECT observed_at, expires_at FROM native_listing_observations');
    assert.equal(row.observed_at, captured);
    assert.equal(row.expires_at, captured + 3700);
    await send([observation('101', {observed_at: captured - 1, time_remaining: 2592000})]);
    [row] = await query(sandbox.dbPath, 'SELECT observed_at, expires_at FROM native_listing_observations');
    assert.equal(row.expires_at, captured + 3700);
    await send([observation('102', {observed_at: captured, time_remaining: 10})]);
    assert.equal((await listings())[0].active_stacks, 1); // Per-UID expiry, before timer.
    await send([observation('103', {observed_at: now() - 2592001, time_remaining: null})]);
    assert.equal((await query(sandbox.dbPath, "SELECT * FROM native_listing_observations WHERE uid = '103'")).length, 0);
});

test('30-day retention hides old native and legacy NULL-expiry rows immediately and physically purges them', async t => {
    const {send, listings, sandbox, base} = await fixture(t);
    await send([observation('101', {time_remaining: null})]);
    await query(sandbox.dbPath, "UPDATE native_listing_observations SET observed_at = strftime('%s', 'now') - 2592001");
    await query(sandbox.dbPath, `INSERT INTO guild_trader_listings
        (game_item_id, server, item_name, guild_name, seller_name, price, quantity, trait_id, discovered_at, expires_at)
        VALUES (123456, 'NA', 'Lifecycle Test Sword', 'Legacy Guild', '@Other', 1, 1, 3, datetime('now', '-31 days'), NULL)`);
    assert.deepEqual(await listings(), []);
    const status = await fetch(base + '/api/status').then(r => r.json());
    assert.equal(status.active_listings, 0);
    const result = await fetch(base + '/api/market/listings/purge-expired', {method: 'POST', headers: {'X-ESO-CSRF': '1'}}).then(r => r.json());
    assert.equal(result.purged, 2);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations')).length, 0);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM guild_trader_listings')).length, 0);
});

test('starting the site removes expired listings without being asked', async t => {
    const {send, sandbox} = await fixture(t);
    assert.equal((await send([observation('201'), observation('202')])).status, 200);
    await query(sandbox.dbPath, "UPDATE native_listing_observations SET expires_at = unixepoch() - 60 WHERE uid = '201'");
    await sandbox.stop();
    await sandbox.start();
    let left;
    for (let wait = 0; wait < 50; wait++) {
        left = (await query(sandbox.dbPath, 'SELECT uid FROM native_listing_observations')).map(row => row.uid);
        if (left.length === 1) break;
        await new Promise(done => setTimeout(done, 100));
    }
    assert.deepEqual(left, ['202']);
});

test('stored legacy rows keep their identity; native takeover cannot double-count or resurrect purchases', async t => {
    const {upload, send, listings, sandbox} = await fixture(t);
    const legacy = {...observation('101'), price: 3.72, active_stacks: 3};
    delete legacy.uid; delete legacy.guild_id;
    // Historical rows are seeded directly in the disposable DB, never through a retired write API.
    for (const seller of [legacy.seller_name, '@Other']) {
        await query(sandbox.dbPath, `INSERT INTO guild_trader_listings
            (game_item_id, item_name, server, guild_name, seller_name, price, total_price,
             quantity, active_stacks, level, quality, trait_id, discovered_at)
            VALUES (?, ?, 'NA', ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-1 day'))`,
        [legacy.game_item_id, legacy.item_name, legacy.guild_name, seller, legacy.price, legacy.total_price,
            legacy.quantity, legacy.active_stacks, legacy.level, legacy.quality, legacy.trait_id]);
    }
    assert.equal((await upload({server: 'NA', listings: [legacy]})).status, 400);
    assert.equal((await listings()).length, 2);
    assert.equal((await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations')).length, 0);
    await send([observation('101'), observation('102')]);
    let rows = await listings();
    assert.equal(rows.find(row => row.seller_name === '@TestSeller').active_stacks, 2);
    await send([], [{uid: '101', guild_id: '88', purchased_at: now()}, {uid: '102', guild_id: '88', purchased_at: now()}]);
    assert.equal((await upload({server: 'NA', listings: [legacy]})).status, 400);
    rows = await listings();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].seller_name, '@Other');
});

test('all market consumers exclude purchased/expired/stale rows while retaining genuine live observations', async t => {
    const {send, sandbox, base, session} = await fixture(t);
    const [character] = await query(sandbox.dbPath, `INSERT INTO characters (name, class, level, user_id)
        VALUES ('Lifecycle Test Character', 'Dragonknight', 50, 1) RETURNING id`);
    await query(sandbox.dbPath, 'INSERT INTO watchlists (character_id, game_item_id, target_price) VALUES (?, 123456, 1000)', [character.id]);
    await query(sandbox.dbPath, `INSERT INTO character_trait_research
        (character_id, crafting_type, equipment_type, trait_id, trait_name, research_status)
        VALUES (?, 'Blacksmithing', 'Sword', 3, 'Precise', 'UNKNOWN')`, [character.id]);
    await query(sandbox.dbPath, 'UPDATE items SET metadata = ? WHERE game_item_id = 123456',
        [JSON.stringify({ raw: { type: 1, equip_type: 5, weapon_type: 3, armor_type: 0 } })]);
    const [build] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role, author)
        VALUES ('Lifecycle Test Build', 'Dragonknight', 'Tank', '@Test') RETURNING id`);
    await query(sandbox.dbPath, `INSERT INTO build_items
        (build_id, slot_id, slot_name, game_item_id, item_name, set_name, is_tradeable)
        VALUES (?, 4, 'Main Hand', 123456, 'Lifecycle Test Sword', 'Lifecycle Test', 1)`, [build.id]);
    await query(sandbox.dbPath, `INSERT INTO trade_requests
        (user_id, request_type, server, game_item_id, item_name, buyer_display_handle, offered_gold_price, status, expires_at)
        VALUES (1, 'WTB', 'NA', 123456, 'Lifecycle Test Sword', '@Test', 1000, 'OPEN', datetime('now', '+1 day'))`);
    const get = async path => {
        const response = await fetch(base + path, {headers: session});
        assert.equal(response.status, 200, path);
        return response.json();
    };
    const check = async available => {
        assert.equal((await get('/api/status')).active_listings, available ? 1 : 0);
        assert.equal((await get(`/api/listings/personalized/${character.id}`)).total, available ? 1 : 0);
        assert.equal((await get(`/api/watchlist/${character.id}/alerts`)).length, available ? 1 : 0);
        assert.equal((await get(`/api/builds/${build.id}/deals`)).deals_by_slot[0].listings.length, available ? 1 : 0);
        assert.equal((await get(`/api/characters/${character.id}/trait-matches`)).available_matches_count, available ? 1 : 0);
    };
    await send([observation('101')]);
    await check(true);
    await send([], [{uid: '101', guild_id: '88', purchased_at: now()}]);
    await check(false);
    await send([observation('102', {time_remaining: 0}), observation('103', {time_remaining: null})]);
    await query(sandbox.dbPath, "UPDATE native_listing_observations SET observed_at = strftime('%s', 'now') - 2592001 WHERE uid = '103'");
    await check(false);
});

test('multiple 500-record chunks and concurrent collectors never reconcile absence or duplicate UIDs', async t => {
    const {send, listings} = await fixture(t);
    const batch = Array.from({length: 501}, (_, i) => observation(String(1000 + i)));
    await send(batch.slice(0, 500));
    await send(batch.slice(500));
    await Promise.all([send(batch.slice(0, 10)), send(batch.slice(0, 10))]);
    assert.equal((await listings())[0].active_stacks, 501);
});

test('the uploader sends a saved game file to the site, and repeating it changes nothing', async t => {
    const {sandbox, base, secret} = await fixture(t);
    const file = path.join(sandbox.root, 'ESOTrade.lua');
    const scan = (uid, time) => `{ ["UID"] = "${uid}", ["GuildId"] = "88", ["ItemId"] = 123456, ["Name"] = "Test Item^n", ["Price"] = 744, ["Qty"] = 200,
        ["Seller"] = "@Test", ["Guild"] = "Test Guild", ["Server"] = "NA", ["Time"] = ${time}, ["Trait"] = 3, ["TimeRemaining"] = 86400 }`;
    const saved = `ESOTradeVars = { ["PlayerName"] = "Uploader Hero", ["PlayerClass"] = 6, ["PlayerLevel"] = 42, ["PlayerAlliance"] = 3,
        ["Scans"] = { ${scan('18446744073709551615', now() - 60)}, ${scan('102', now() - 60)}, ${scan('103', now() - 60).replace('123456', '999999')} },
        ["Purchases"] = { { ["UID"] = "102", ["GuildId"] = "88", ["Time"] = ${now()}, ["Server"] = "NA" } },
        ["Gear"] = { { ["Slot"] = 0, ["Name"] = "Hat", ["Quality"] = 5 } },
        ["TraitResearch"] = { { ["EquipmentType"] = "Bow", ["CraftingType"] = "Woodworking", ["TraitId"] = 1, ["TraitName"] = "Powered", ["Status"] = "COMPLETED" } } }`;
    const env = createSanitizedEnv({ESOTRADE_HOME: path.join(sandbox.root, 'uploader'), ESOTRADE_AUTH_TOKEN: secret, PYTHONIOENCODING: 'utf8'});
    // It would otherwise look for an older uploader's queue in this project's own database.
    const start = "import sys, watcher; watcher.OLD_DATABASE = ''; sys.exit(watcher.main(sys.argv[1:]))";
    const args = ['-B', '-c', start, '--once', '--file', file, '--server-url', base];
    for (let round = 0; round < 2; round++) {
        fs.writeFileSync(file, `${saved}\n-- ${round}`);
        const options = {cwd: __dirname, env, encoding: 'utf8', timeout: 20000};
        let python = spawnSync('python', args, options);
        if (python.error?.code === 'ENOENT') python = spawnSync('python3', args, options);
        assert.equal(python.status, 0, python.stderr);
        assert.match(python.stdout, /1 waiting: The website's item list/);
        assert.deepEqual(await query(sandbox.dbPath, 'SELECT uid, total_price FROM native_listing_observations'), [{uid: '18446744073709551615', total_price: 744}]);
        assert.deepEqual(await query(sandbox.dbPath, 'SELECT uid FROM native_listing_tombstones'), [{uid: '102'}]);
        assert.deepEqual(await query(sandbox.dbPath, "SELECT c.class, c.level, c.alliance, g.item_name FROM characters c JOIN character_gear g ON g.character_id = c.id WHERE c.name = 'Uploader Hero'"),
            [{class: 'Templar', level: 42, alliance: 3, item_name: 'Hat'}]);
        assert.deepEqual(await query(sandbox.dbPath, "SELECT research_status FROM character_trait_research WHERE equipment_type = 'Bow' AND trait_id = 1"), [{research_status: 'COMPLETED'}]);
    }
});

test('disjoint single-guild page uploads, guild-switch sequences, and empty uploads preserve unseen UIDs across guilds', async t => {
    const {upload, send, listings, sandbox} = await fixture(t);
    const baseTime = now() - 120;
    const guildB = (uid, overrides = {}) => observation(uid, {guild_id: '89', guild_name: 'Second Guild', ...overrides});
    // Guild A (88) initial page observes UIDs 301 and 302.
    assert.equal((await send([
        observation('301', {observed_at: baseTime}),
        observation('302', {observed_at: baseTime}),
    ])).status, 200);
    // Switch to Guild B (89) and observe UIDs 401 and 402.
    assert.equal((await send([
        guildB('401', {observed_at: baseTime + 30}),
        guildB('402', {observed_at: baseTime + 30}),
    ])).status, 200);
    // Switch back to Guild A (88) and upload a disjoint page containing only UID 303.
    assert.equal((await send([
        observation('303', {observed_at: baseTime + 60}),
    ])).status, 200);
    // Empty observation-only uploads (both lifecycle v1 and legacy) are rejected without deleting any stored rows,
    // and an empty-observations purchase batch removes only its targeted UID.
    assert.equal((await send([], [])).status, 400);
    assert.equal((await upload({server: 'NA', listings: []})).status, 400);
    assert.equal((await send([], [{uid: '499', guild_id: '89', purchased_at: baseTime + 90}])).status, 200);
    const rows = (await listings()).sort((a, b) => a.guild_name.localeCompare(b.guild_name));
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(r => ({guild: r.guild_name, stacks: r.active_stacks})), [
        {guild: 'Second Guild', stacks: 2},
        {guild: 'Test Guild', stacks: 3},
    ]);
    const stored = await query(sandbox.dbPath, 'SELECT guild_id, uid FROM native_listing_observations ORDER BY guild_id, uid');
    assert.deepEqual(stored.map(r => `${r.guild_id}:${r.uid}`), ['88:301', '88:302', '88:303', '89:401', '89:402']);
});
