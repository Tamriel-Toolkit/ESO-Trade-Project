const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createSandbox, createSanitizedEnv, assertIsolatedDatabasePath, query } = require('../test-support/sandbox');
const { sessionCookie, signIn } = require('../test-support/session');
const { hashSecret } = require('../sessions');
const { prepareProductionCatalog } = require('../test-support/production-catalog');
const { PNG } = require('../test-support/test-image');

async function fixture(t, options) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    if (options?.mode === 'production') await prepareProductionCatalog(sandbox);
    const port = await sandbox.start(options);
    const request = (route, options = {}) => fetch(`http://127.0.0.1:${port}${route}`, {
        ...options, signal: AbortSignal.timeout(10000),
    });
    return { sandbox, request, base: `http://127.0.0.1:${port}` };
}

const post = body => ({ method: 'POST', headers: { 'content-type': 'application/json', 'x-eso-csrf': '1' }, body: JSON.stringify(body) });

test('icons distinguish download, disk cache, fallback, validation, and single-flight', { timeout: 30000 }, async t => {
    const { sandbox, request } = await fixture(t);
    const cache = path.join(sandbox.backend, 'exports', 'icon-cache');
    const names = ['cached', 'concurrent', 'missing', 'html', 'empty', 'oversized', 'timeout', 'network'];
    for (const [index, name] of names.entries()) await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, icon_url)
        VALUES (${900001 + index}, '${name}', 'https://esoicons.uesp.net/esoui/art/icons/${name}.dds')`);
    await t.test('download bytes and cache hit are exact, not a fallback', async () => {
        for (let i = 0; i < 2; i++) {
            const response = await request('/api/icons/cached.png');
            assert.equal(response.status, 200);
            assert.match(response.headers.get('content-type'), /^image\/png/);
            assert.match(response.headers.get('cache-control'), /immutable/);
            assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin');
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
        }
        assert.equal(sandbox.downloads.get('cached.png'), 1);
        assert.deepEqual(fs.readFileSync(path.join(cache, 'cached.png')), PNG);
    });
    await t.test('invalid filenames never reach upstream', async () => {
        const before = [...sandbox.downloads];
        for (const name of ['bad.svg', 'bad..png', 'bad%2Ffile.png', '%2e%2e%5Cescape.png']) {
            const response = await request(`/api/icons/${name}`);
            assert.equal(response.status, 400, name);
            assert.equal((await response.json()).error, 'Invalid icon filename.');
        }
        assert.deepEqual([...sandbox.downloads], before);
    });
    await t.test('icons no item uses are never downloaded', async () => {
        const before = [...sandbox.downloads];
        const response = await request('/api/icons/made_up_name.png');
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
        assert.deepEqual([...sandbox.downloads], before);
    });
    await t.test('upstream failures return local SVG and do not cache corrupt files', async () => {
        const fallback = fs.readFileSync(path.join(sandbox.backend, 'assets', 'item-icon-fallback.svg'));
        for (const name of ['missing', 'html', 'empty', 'oversized', 'timeout', 'network']) {
            const filename = `${name}.png`;
            // The second request gets the placeholder without asking the source again.
            for (let attempt = 0; attempt < 2; attempt++) {
                const response = await request(`/api/icons/${filename}`);
                assert.equal(response.status, 200);
                assert.match(response.headers.get('content-type'), /^image\/svg\+xml/);
                assert.match(response.headers.get('cache-control'), /max-age=300/);
                assert.deepEqual(Buffer.from(await response.arrayBuffer()), fallback);
            }
            assert.equal(sandbox.downloads.get(filename), 1);
            assert.equal(fs.existsSync(path.join(cache, filename)), false);
        }
        assert.ok(fs.readdirSync(cache).every(name => !name.endsWith('.tmp')));
    });
    await t.test('simultaneous cache misses share one download', async () => {
        const requests = Array.from({ length: 8 }, () => request('/api/icons/concurrent.png'));
        const all = Promise.all(requests);
        // Keep the upstream promise pending while other incoming requests join it.
        for (let attempt = 0; !sandbox.downloads.has('concurrent.png'); attempt++) {
            assert.ok(attempt < 100, 'Concurrent upstream request never started');
            await delay(10);
        }
        await delay(50);
        sandbox.releaseIcon();
        for (const response of await all) {
            assert.equal(response.status, 200);
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
        }
        assert.equal(sandbox.downloads.get('concurrent.png'), 1);
        assert.ok(fs.readdirSync(cache).every(name => !name.endsWith('.tmp')));
    });
});

test('production auth rejects expired sessions and disables development endpoints', { timeout: 30000 }, async t => {
    const { sandbox, request } = await fixture(t, { mode: 'production' });
    await query(sandbox.dbPath, `INSERT INTO items (game_item_id, name, category, subcategory)
        VALUES (999999, 'Legacy link', 'Legacy', 'Legacy category')`);
    assert.equal((await (await request('/api/status')).json()).catalog_items, 140000);
    assert.equal((await (await request('/api/items?search=Legacy')).json()).total, 0);
    assert.equal((await (await request('/api/taxonomy')).json()).Legacy, undefined);
    assert.equal((await (await request('/api/items/999999')).json()).name, 'Legacy link');
    const registration = await request('/api/auth/register', post({
        username: 'ProductionFixture', email: 'production@example.test', password: 'FixturePassword123!', eso_handle: '@ProductionFixture',
    }));
    assert.equal(registration.status, 200);
    assert.equal((await registration.json()).token, undefined);
    const cookie = registration.headers.get('set-cookie');
    assert.match(cookie, /^__Host-eso_session=web_[a-f0-9]{64}; Max-Age=604800; Path=\/; Expires=[^;]+; HttpOnly; Secure; SameSite=Lax$/);
    const headers = { Cookie: sessionCookie(cookie) };
    assert.equal((await request('/api/auth/me', { headers })).status, 200);
    assert.equal((await request('/api/auth/me', { headers: { ...headers, Origin: 'https://market.test' } })).status, 200);
    assert.equal((await request('/api/auth/me', { headers: { ...headers, Origin: 'http://localhost:5173' } })).status, 403);

    await query(sandbox.dbPath, "UPDATE sessions SET expires_at = ? WHERE token = ?", ['2000-01-01T00:00:00.000Z', hashSecret(headers.Cookie.split('=')[1])]);
    const response = await request('/api/auth/me', { headers });
    assert.equal(response.status, 401);
    assert.equal(typeof (await response.json()).error, 'string');
    // Expired rows may remain until the hourly cleanup; denial, not eager deletion, is the contract.

    // Even ENABLE_DEV_ENDPOINTS=true cannot override NODE_ENV=production.
    for (const [route, method] of [
        ['/api/dev/bypass-login', 'POST'], ['/api/dev/users', 'GET'],
        ['/api/dev/users/1', 'DELETE'], ['/api/market/dev/clear-listings', 'POST'],
    ]) {
        const response = await request(route, { method, headers: { 'X-ESO-CSRF': '1' } });
        assert.equal(response.status, 404, route);
        await response.text();
    }
    const malformed = await request('/api/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-eso-csrf': '1' }, body: '{"incomplete":',
    });
    assert.equal(malformed.status, 400);
    await malformed.text();
    assert.equal((await request('/api/taxonomy')).status, 200, 'Malformed input must not crash the server');
});

test('native upload SQL failure rolls back the whole batch; replay is idempotent', { timeout: 30000 }, async t => {
    const { sandbox, request, base } = await fixture(t);
    await query(sandbox.dbPath, "INSERT INTO items (game_item_id, name) VALUES (1129, 'Isolated scan item')");
    const account = await signIn(base, { user_id: 1 });
    const upload = async observations => {
        const options = post({ lifecycle_version: 1, server: 'NA', observations, player_name: 'AtomicScanCharacter' });
        options.headers = account.upload;
        return request('/api/market/upload-scans', options);
    };
    const listing = { uid: '101', guild_id: '88', game_item_id: 1129, item_name: 'Isolated scan fixture',
        total_price: 744, quantity: 200, seller_name: '@FailureFixture',
        guild_name: 'Isolated fixture', level: 1, quality: 1, trait_id: 0,
        observed_at: Math.floor(Date.now() / 1000), time_remaining: 86400 };
    const unknown = await upload([listing, { ...listing, uid: '108', game_item_id: 999999 }]);
    assert.equal(unknown.status, 409);
    const pending = await unknown.json();
    assert.equal(pending.code, 'UNKNOWN_CATALOG_ITEM');
    assert.deepEqual(pending.game_item_ids, [999999]);
    assert.equal(pending.accepted, undefined);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations'), []);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT id FROM characters WHERE name = ?', ['AtomicScanCharacter']), []);
    const invalid = await upload([{ ...listing, quantity: -1 }]);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, 'INVALID_SOURCE_RECORD');
    await query(sandbox.dbPath, `CREATE TRIGGER reject_scan_fixture BEFORE INSERT ON native_listing_observations
        WHEN NEW.seller_name = '@RejectedFixture' BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END`);
    const failed = await upload([listing, { ...listing, uid: '102', seller_name: '@RejectedFixture' }]);
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).code, 'SCAN_SYNC_FAILED');
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT uid FROM native_listing_observations'), []);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT * FROM native_listing_groups'), []);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT id FROM characters WHERE name = ?', ['AtomicScanCharacter']), []);
    for (let i = 0; i < 2; i++) {
        const response = await upload([listing, { ...listing, uid: '102' }]);
        assert.equal(response.status, 200);
        await response.json();
    }
    assert.deepEqual(await query(sandbox.dbPath,
        'SELECT active_stacks, price, total_price FROM guild_trader_active_listings WHERE seller_name = ?', [listing.seller_name]),
    [{ active_stacks: 2, price: 3.72, total_price: 744 }]);

    // A later failure must restore an existing observation and scanner metadata updated earlier in the transaction.
    await query(sandbox.dbPath, "UPDATE characters SET class = 'Templar', level = 25 WHERE name = 'AtomicScanCharacter'");
    const before = await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations ORDER BY uid');
    const refreshed = await upload([{ ...listing, observed_at: listing.observed_at + 1 },
        { ...listing, uid: '103', seller_name: '@RejectedFixture' }]);
    assert.equal(refreshed.status, 500);
    await refreshed.json();
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT * FROM native_listing_observations ORDER BY uid'), before);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT class, level FROM characters WHERE name = ?', ['AtomicScanCharacter']),
        [{ class: 'Templar', level: 25 }]);

    // A failing concurrent batch must not roll back a successful independent upload.
    const simultaneous = await Promise.all([
        upload([{ ...listing, uid: '104', seller_name: '@ConcurrentGood', guild_name: 'Independent fixture' }]),
        upload([{ ...listing, uid: '105', seller_name: '@RejectedFixture' }]),
    ]);
    assert.deepEqual(simultaneous.map(response => response.status), [200, 500]);
    await Promise.all(simultaneous.map(response => response.json()));
    assert.equal((await query(sandbox.dbPath,
        'SELECT uid FROM native_listing_observations WHERE seller_name = ?', ['@ConcurrentGood'])).length, 1);
});

test('character, inventory, build and maintenance writes isolate a failed build during scan ingestion', async t => {
    const { sandbox, request, base } = await fixture(t);
    await query(sandbox.dbPath, "INSERT INTO items (game_item_id, name) VALUES (1129, 'Concurrent fixture')");
    const account = await signIn(base, { user_id: 1 });
    const mutate = (route, body) => {
        const options = post(body);
        options.headers = account.headers(route);
        return request(route, options);
    };
    const character = { character_name: 'ConcurrentFixture', gear: [{ slot_id: 0, item_name: 'Hat' }] };
    const created = await mutate('/api/characters/upload-gear', character);
    assert.equal(created.status, 200);
    const { character_id } = await created.json();
    await query(sandbox.dbPath, `CREATE TRIGGER reject_item BEFORE INSERT ON build_items
        BEGIN SELECT RAISE(ABORT, 'reject fixture build item'); END`);
    const responses = await Promise.all([
        mutate('/api/builds', { title: 'RollbackFixture', class: 'Templar', role: 'Tank', items: [{}] }),
        mutate('/api/characters/upload-gear', character),
        mutate('/api/inventory/sync', { character_id, inventory: [{ game_item_id: 1129, quantity: 4 }] }),
        mutate('/api/market/listings/purge-expired', {}),
        mutate('/api/requests', { request_type: 'WTB', server: 'NA', game_item_id: 1129,
            item_name: 'Request fixture', offered_gold_price: 45 }),
        mutate('/api/market/upload-scans', { lifecycle_version: 1, server: 'NA', observations: [{
            uid: '18446744073709551615', guild_id: '88', game_item_id: 1129, item_name: 'Concurrent fixture',
            total_price: 44, quantity: 1, seller_name: '@Fixture', guild_name: 'Fixture', level: 1,
            quality: 1, trait_id: 0, observed_at: Math.floor(Date.now() / 1000), time_remaining: 86400
        }] })
    ]);
    assert.deepEqual(responses.map(response => response.status), [500, 200, 200, 200, 201, 200]);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT id FROM builds WHERE title = ?', ['RollbackFixture']), []);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT quantity FROM user_inventory WHERE character_id = ?', [character_id]), [{ quantity: 4 }]);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT uid FROM native_listing_observations'), [{ uid: '18446744073709551615' }]);
    const search = '/api/market/listings?server=NA&search=Concurrent';
    const before = await (await request(search)).json();
    assert.ok(before.listings.some(row => row.seller_name === '@Fixture'));
    await sandbox.stop();
    const port = await sandbox.start();
    const after = await fetch(`http://127.0.0.1:${port}${search}`).then(response => response.json());
    assert.deepEqual(after.listings.map(row => row.item_name), before.listings.map(row => row.item_name));
    assert.deepEqual(await query(sandbox.dbPath, 'PRAGMA foreign_key_check'), []);

});

test('external writer contention returns 503 while committed data remains readable', async t => {
    const { sandbox, request } = await fixture(t);
    const sqlite3 = require('sqlite3');
    const { statements } = require('../sqlite_writer');
    const external = new sqlite3.Database(sandbox.dbPath);
    const { run } = statements(external);
    try {
        await run('BEGIN IMMEDIATE');
        const purge = request('/api/market/listings/purge-expired', post({}));
        assert.equal((await request('/api/status')).status, 200);
        assert.equal((await purge).status, 503);
    } finally {
        await run('ROLLBACK');
        await new Promise((resolve, reject) => external.close(err => err ? reject(err) : resolve()));
    }
    assert.equal((await request('/api/market/listings/purge-expired', post({}))).status, 200);
});

test('legacy listing migration backfills exact totals and is repeatable across restart', { timeout: 30000 }, async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    await query(sandbox.dbPath, `CREATE TABLE guild_trader_listings (
        id INTEGER PRIMARY KEY, game_item_id INTEGER, server TEXT, seller_name TEXT,
        price INTEGER, quantity INTEGER, active_stacks INTEGER DEFAULT 1, guild_name TEXT,
        location TEXT, level INTEGER DEFAULT 1, quality INTEGER DEFAULT 1,
        trait_id INTEGER DEFAULT 0, expires_at TEXT, discovered_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
    await query(sandbox.dbPath, `INSERT INTO guild_trader_listings
        (id, game_item_id, server, seller_name, price, quantity, guild_name)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, [10, 1129, 'NA', '@LegacyFixture', 10, 3, 'Legacy fixture']);
    for (let i = 0; i < 2; i++) {
        await sandbox.start();
        assert.deepEqual(await query(sandbox.dbPath,
            'SELECT id, price, quantity, total_price FROM guild_trader_listings WHERE seller_name = ?', ['@LegacyFixture']),
        [{ id: 10, price: 10, quantity: 3, total_price: 30 }]);
        await sandbox.stop();
    }
});

test('a schema migration error prevents serving a partially initialized database', { timeout: 30000 }, async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    await query(sandbox.dbPath, `CREATE TABLE guild_trader_listings (
        id INTEGER PRIMARY KEY, game_item_id INTEGER, server TEXT, seller_name TEXT, guild_name TEXT,
        location TEXT, price INTEGER, total_price INTEGER, quantity INTEGER, expires_at TEXT, discovered_at TEXT)`);
    await query(sandbox.dbPath, "INSERT INTO guild_trader_listings (id, price, quantity) VALUES (1, 50, 2)");
    await query(sandbox.dbPath, `CREATE TRIGGER fail_backfill BEFORE UPDATE OF total_price ON guild_trader_listings
        BEGIN SELECT RAISE(ABORT, 'migration fixture failure'); END`);
    await assert.rejects(sandbox.start(), /Startup aborted/);
    assert.match(sandbox.logs, /Migration 1 \(baseline\) failed: .*migration fixture failure/);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT total_price FROM guild_trader_listings WHERE id = 1'),
        [{ total_price: null }]);
});

test('failed startup cleans up its owned sandbox', { timeout: 30000 }, async () => {
    const sandbox = createSandbox();
    try {
        await assert.rejects(sandbox.start({ trustProxy: 'not-a-valid-proxy' }), /Invalid TRUST_PROXY/);
    } finally {
        await sandbox.dispose();
    }
    assert.equal(fs.existsSync(sandbox.root), false);
});

test('ambient DB_PATH cannot redirect a test server to external data', { timeout: 30000 }, async () => {
    const sandbox = createSandbox();
    const sentinel = path.join(sandbox.root, 'do-not-touch.db');
    const original = Buffer.from('Not a database: this fixture must never be opened by SQLite.');
    fs.writeFileSync(sentinel, original);
    const fixedTime = new Date('2025-01-15T12:00:00.000Z');
    fs.utimesSync(sentinel, fixedTime, fixedTime);
    const statBefore = fs.statSync(sentinel, { bigint: true });
    const previous = process.env.DB_PATH;
    process.env.DB_PATH = sentinel;
    try {
        await sandbox.start();
        const statAfter = fs.statSync(sentinel, { bigint: true });
        assert.deepEqual(fs.readFileSync(sentinel), original);
        assert.equal(statAfter.mtimeNs, statBefore.mtimeNs);
        assert.notEqual(sandbox.dbPath, sentinel);
    } finally {
        if (previous === undefined) delete process.env.DB_PATH;
        else process.env.DB_PATH = previous;
        await sandbox.dispose();
    }
});

test('sandbox database guard rejects paths outside the allocated temporary directory and preserves external sentinels', { timeout: 30000 }, async () => {
    const externalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eso-external-sentinel-'));
    const sentinel = path.join(externalDir, 'sentinel.db');
    const original = Buffer.from('EXTERNAL-SENTINEL-BYTES-DO-NOT-OPEN');
    fs.writeFileSync(sentinel, original);
    const fixedTime = new Date('2025-01-15T12:00:00.000Z');
    fs.utimesSync(sentinel, fixedTime, fixedTime);
    const statBefore = fs.statSync(sentinel, { bigint: true });

    const sandboxA = createSandbox();
    const sandboxB = createSandbox();
    try {
        for (const badPath of [
            '',
            ':memory:',
            `file:${sandboxA.dbPath}`,
            sentinel,
            path.resolve(__dirname, '../exports/eso_catalog.db'),
            path.join(sandboxA.root, '..', 'escaped.db'),
            sandboxB.dbPath,
        ]) {
            assert.throws(() => assertIsolatedDatabasePath(badPath, sandboxA.root), /Unsafe test database path/);
            await assert.rejects(query(badPath, 'SELECT 1', [], sandboxA.root), /Unsafe test database path/);
            await assert.rejects(sandboxA.start({ dbPath: badPath }), /Unsafe test database path/);
        }
        await assert.rejects(query(sentinel, 'SELECT 1'), /Unsafe test database path/);

        const statAfter = fs.statSync(sentinel, { bigint: true });
        assert.deepEqual(fs.readFileSync(sentinel), original);
        assert.equal(statAfter.mtimeNs, statBefore.mtimeNs);
    } finally {
        await sandboxA.dispose();
        await sandboxB.dispose();
        fs.rmSync(externalDir, { recursive: true, force: true });
    }
    await assert.rejects(query(sandboxA.dbPath, 'SELECT 1'), /Unsafe test database path|Inactive/);
});

test('sandbox child processes do not inherit credentials, DB_PATH, or dotenv files', { timeout: 30000 }, async t => {
    const leakedEnv = {
        PATH: '/usr/bin:/bin',
        DB_PATH: '/tmp/ambient-prod.db',
        BLAKE_API_TOKEN: 'leaked_blake_token_value',
        DEMO_API_TOKEN: 'leaked_demo_token_value',
        BLAKE_DEFAULT_PASSWORD: 'LeakedBlakePassword!',
        DEMO_DEFAULT_PASSWORD: 'LeakedDemoPassword!',
        ESOTRADE_AUTH_TOKEN: 'leaked_sync_token',
        GITHUB_TOKEN: 'leaked_github_token',
        NODE_OPTIONS: '--require /tmp/bad.js',
    };
    const sanitized = createSanitizedEnv({ NODE_ENV: 'test' }, leakedEnv);
    assert.equal(sanitized.DB_PATH, undefined);
    assert.equal(sanitized.BLAKE_API_TOKEN, undefined);
    assert.equal(sanitized.DEMO_API_TOKEN, undefined);
    assert.equal(sanitized.BLAKE_DEFAULT_PASSWORD, undefined);
    assert.equal(sanitized.DEMO_DEFAULT_PASSWORD, undefined);
    assert.equal(sanitized.ESOTRADE_AUTH_TOKEN, undefined);
    assert.equal(sanitized.GITHUB_TOKEN, undefined);
    assert.equal(sanitized.NODE_OPTIONS, undefined);

    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());

    const previousBlake = process.env.BLAKE_API_TOKEN;
    const previousDemo = process.env.DEMO_API_TOKEN;
    process.env.BLAKE_API_TOKEN = 'ambient_secret_blake_token';
    process.env.DEMO_API_TOKEN = 'ambient_secret_demo_token';
    try {
        const dotenvPath = path.join(sandbox.backend, '.env');
        fs.writeFileSync(dotenvPath, 'BLAKE_API_TOKEN=dotenv_blake_token\n');
        await assert.rejects(sandbox.start(), /Unsafe dotenv file present in test sandbox/);
        fs.unlinkSync(dotenvPath);

        await sandbox.start();
        const tokens = await query(sandbox.dbPath, 'SELECT api_token FROM users');
        for (const { api_token } of tokens) {
            assert.notEqual(api_token, 'ambient_secret_blake_token');
            assert.notEqual(api_token, 'ambient_secret_demo_token');
            assert.notEqual(api_token, 'dotenv_blake_token');
        }
    } finally {
        if (previousBlake === undefined) delete process.env.BLAKE_API_TOKEN;
        else process.env.BLAKE_API_TOKEN = previousBlake;
        if (previousDemo === undefined) delete process.env.DEMO_API_TOKEN;
        else process.env.DEMO_API_TOKEN = previousDemo;
    }
});

test('clean production boot requires a verified import before opening the API or creating fixture rows', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    await assert.rejects(sandbox.start({ mode: 'production' }), /Catalog verification failed/);
    assert.deepEqual(await query(sandbox.dbPath, "SELECT name FROM sqlite_master WHERE type='table'"), []);
    for (const mode of ['test', 'development']) {
        await sandbox.start({ mode });
        for (const table of ['items', 'guild_trader_listings', 'native_listing_observations']) {
            assert.deepEqual(await query(sandbox.dbPath, `SELECT COUNT(*) AS n FROM ${table}`), [{ n: 0 }]);
        }
        await sandbox.stop();
    }
});

test('production catalog verification detects edited items, missing members and invalid provenance', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    await prepareProductionCatalog(sandbox);
    const run = (sql, params = []) => query(sandbox.dbPath, sql, params);
    await run("UPDATE items SET name = 'Changed' WHERE game_item_id = 10");
    await assert.rejects(sandbox.start({ mode: 'production' }), /Stored catalog items differ/);
    await run("UPDATE items SET name = 'Isolated catalog 10' WHERE game_item_id = 10");
    await run('DELETE FROM catalog_members WHERE game_item_id = 10');
    await assert.rejects(sandbox.start({ mode: 'production' }), /membership count differs/);
    await run('INSERT INTO catalog_members VALUES (10)');
    await run("UPDATE catalog_manifest SET source_url = 'https://example.invalid/catalog'");
    await assert.rejects(sandbox.start({ mode: 'production' }), /catalog manifest is missing, incomplete or unsupported/);
});
