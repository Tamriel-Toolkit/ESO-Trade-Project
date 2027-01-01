const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createSandbox, createSanitizedEnv, query } = require('../test-support/sandbox');
const { MIGRATIONS, migrate } = require('../migrations');
const { withTransaction } = require('../sqlite_writer');

const backend = path.resolve(__dirname, '..');
const quiet = { log() {} };
const SCHEMA = "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name";
const VERSIONS = MIGRATIONS.map(migration => migration.version);
const LEDGER = 'SELECT version, name, checksum, app_revision, duration_ms FROM _schema_migrations';

function setup(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    fs.writeFileSync(sandbox.dbPath, '');
    const all = (sql, params) => query(sandbox.dbPath, sql, params);
    const seed = sql => withTransaction(sandbox.dbPath, (run, get, all, exec) => exec(sql));
    const backups = () => fs.readdirSync(path.dirname(sandbox.dbPath)).filter(name => name.includes('.before-'));
    return { sandbox, dbPath: sandbox.dbPath, all, seed, backups };
}

// A database as early versions of the app made it: other keys, missing columns, an outdated index.
const OLD_DATABASE = `
    CREATE TABLE items (id TEXT PRIMARY KEY, game_item_id INTEGER UNIQUE, name TEXT, category TEXT,
        subcategory TEXT, rarity INTEGER, icon_url TEXT, metadata TEXT);
    INSERT INTO items (id, game_item_id, name) VALUES ('a', 123, 'Old sword');
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL, eso_handle TEXT, api_token TEXT UNIQUE NOT NULL, role TEXT, created_at TEXT);
    INSERT INTO users (id, email, username, password_hash, api_token) VALUES (7, 'a@example.test', 'Ann', 'x', 'secret');
    CREATE TABLE characters (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, class TEXT, level INTEGER,
        is_master_crafter INTEGER DEFAULT 0, last_sync_at TEXT, user_id INTEGER);
    INSERT INTO characters (id, name, user_id) VALUES (3, 'Ann of Test', 7);
    CREATE TABLE guild_trader_listings (id INTEGER PRIMARY KEY AUTOINCREMENT, game_item_id INTEGER, server TEXT,
        price INTEGER, quantity INTEGER, guild_name TEXT, location TEXT, expires_at TEXT, discovered_at TEXT);
    INSERT INTO guild_trader_listings (game_item_id, server, price, quantity) VALUES (123, 'NA', 50, 4);
    CREATE INDEX idx_listings_server ON guild_trader_listings(price);
    CREATE TABLE native_listing_tombstones (server TEXT NOT NULL, uid TEXT NOT NULL, guild_id TEXT NOT NULL,
        purchased_at INTEGER NOT NULL, PRIMARY KEY(server, uid));
    INSERT INTO native_listing_tombstones VALUES ('NA', '9007199254740993123', '5', 1);
    CREATE TABLE someone_elses (note TEXT);
`;

test('a new database gets the full schema once, and restarting changes nothing', async t => {
    const { dbPath, all, backups } = setup(t);
    assert.deepEqual((await migrate(dbPath, { logger: quiet })).applied, MIGRATIONS.map(migration => migration.version));
    const schema = await all(SCHEMA);
    const ledger = await all(LEDGER);
    assert.equal(ledger.length, MIGRATIONS.length);
    assert.match(ledger[0].checksum, /^[0-9a-f]{64}$/);
    assert.ok(ledger[0].app_revision);

    assert.deepEqual((await migrate(dbPath, { logger: quiet })).applied, []);
    assert.deepEqual(await all(SCHEMA), schema);
    assert.deepEqual(await all(LEDGER), ledger);
    assert.deepEqual(backups(), [], 'an empty database needs no backup');
});

test('an older database keeps its rows, gains what it lacked and is backed up first', async t => {
    const { dbPath, all, seed, backups } = setup(t);
    await seed(OLD_DATABASE);
    const { backup } = await migrate(dbPath, { logger: quiet });

    assert.deepEqual(await all('SELECT game_item_id, name, set_name FROM items'), [{ game_item_id: 123, name: 'Old sword', set_name: null }]);
    assert.deepEqual(await all('SELECT id, username, api_token FROM users'), [{ id: 7, username: 'Ann', api_token: 'unused-7' }]);
    assert.deepEqual(await all('SELECT id, user_id, alliance FROM characters'), [{ id: 3, user_id: 7, alliance: 1 }]);
    assert.deepEqual(await all('SELECT price, total_price FROM guild_trader_listings'), [{ price: 50, total_price: 200 }]);
    assert.deepEqual(await all('SELECT uid FROM native_listing_tombstones'), [{ uid: '9007199254740993123' }]);
    assert.match((await all("SELECT sql FROM sqlite_master WHERE name = 'idx_listings_server'"))[0].sql, /\(server\)/);
    assert.equal((await all("SELECT 1 FROM sqlite_master WHERE name = 'someone_elses'")).length, 1);

    assert.deepEqual(backups(), [path.basename(backup)]);
    assert.deepEqual(await query(backup, 'SELECT api_token FROM users'), [{ api_token: 'secret' }]);
    assert.equal((await query(backup, "SELECT 1 FROM sqlite_master WHERE name = '_schema_migrations'")).length, 0);

    // Going back means putting that copy in place; it can then be upgraded again.
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
    fs.copyFileSync(backup, dbPath);
    assert.deepEqual((await migrate(dbPath, { logger: quiet })).applied, VERSIONS);
});

test('giving characters an ESO identity keeps them and everything that belongs to them', async t => {
    const { dbPath, all, seed } = setup(t);
    await migrate(dbPath, { logger: quiet, migrations: MIGRATIONS.slice(0, 3) });
    await seed(`INSERT INTO items (game_item_id, name) VALUES (5, 'Hat');
        INSERT INTO users (id, username, email, password_hash, api_token) VALUES (70, 'Ann', 'ann@example.test', 'x', 'unused-70');
        INSERT INTO characters (id, user_id, name, class) VALUES (3, 70, 'Ann', 'Warden'), (4, NULL, 'Nobody', NULL), (90, 70, 'Gone', NULL);
        DELETE FROM characters WHERE id = 90;
        INSERT INTO character_gear (character_id, slot_id, game_item_id, item_name, item_link) VALUES (3, 0, 5, 'Hat', '');
        INSERT INTO character_trait_research (character_id, crafting_type, equipment_type, trait_id, trait_name) VALUES (3, 'Blacksmithing', 'Axe', 1, 'Powered');
        INSERT INTO knowledge (character_id, game_item_id) VALUES (3, 5);
        INSERT INTO user_inventory (character_id, game_item_id, quantity) VALUES (3, 5, 2);
        INSERT INTO watchlists (character_id, game_item_id, target_price) VALUES (3, 5, 9);`);
    assert.deepEqual((await migrate(dbPath, { logger: quiet })).applied, VERSIONS.slice(3));
    assert.deepEqual(await all('SELECT id, user_id, name, class, native_id FROM characters'), [
        { id: 3, user_id: 70, name: 'Ann', class: 'Warden', native_id: null }, { id: 4, user_id: null, name: 'Nobody', class: null, native_id: null }]);
    for (const table of ['character_gear', 'character_trait_research', 'knowledge', 'user_inventory', 'watchlists']) {
        assert.deepEqual(await all(`SELECT character_id FROM ${table}`), [{ character_id: 3 }], table);
    }
    assert.deepEqual(await all('PRAGMA foreign_key_check'), []);
    // The number of a removed character is not used again, and removing one still takes its things along.
    await seed("INSERT INTO characters (name) VALUES ('Ann'); DELETE FROM characters WHERE id = 3;");
    assert.deepEqual(await all("SELECT id FROM characters WHERE name = 'Ann'"), [{ id: 91 }]);
    assert.deepEqual(await all('SELECT * FROM knowledge'), []);
});

test('an old database that cannot be brought up to date is left alone', async t => {
    const { dbPath, all, seed, backups } = setup(t);
    await seed('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, email TEXT, password_hash TEXT, api_token TEXT)');
    const before = await all(SCHEMA);
    await assert.rejects(migrate(dbPath, { logger: quiet }), /missing unique key users\(username\).*missing unique key users\(email\)|missing unique key users\(email\)/);
    assert.deepEqual(await all(SCHEMA), before);
    assert.deepEqual(backups(), []);
});

test('a failing migration undoes everything in that upgrade', async t => {
    const { sandbox, dbPath, all, seed, backups } = setup(t);
    await migrate(dbPath, { logger: quiet });
    const before = await all(SCHEMA);
    fs.writeFileSync(path.join(sandbox.backend, 'migrations/good.sql'), 'CREATE TABLE extra (id INTEGER);');
    fs.writeFileSync(path.join(sandbox.backend, 'migrations/bad.sql'), 'INSERT INTO extra VALUES (1); ALTER TABLE nowhere ADD COLUMN x;');
    const latest = MIGRATIONS.length;
    const next = [...MIGRATIONS, { version: latest + 1, name: 'good', files: ['migrations/good.sql'] }];
    const options = { directory: sandbox.backend, logger: quiet };
    await assert.rejects(migrate(dbPath, { ...options, migrations: [...next, { version: latest + 2, name: 'bad', files: ['migrations/bad.sql'] }] }),
        new RegExp(`Migration ${latest + 2} \\(bad\\) failed: .*nowhere`));
    assert.deepEqual(await all(SCHEMA), before);
    assert.equal((await all(LEDGER)).length, latest);
    assert.deepEqual(backups(), []);

    // Without the broken file the same upgrade works, and older code then refuses the database.
    assert.deepEqual((await migrate(dbPath, { ...options, migrations: next })).applied, [latest + 1]);
    await assert.rejects(migrate(dbPath, { logger: quiet }), new RegExp(`at schema version ${latest + 1}, but this app only knows up to ${latest}`));
    await seed('DROP TABLE extra');
    await assert.rejects(migrate(dbPath, { ...options, migrations: next }), /missing table extra/);
});

test('edited migrations and changed tables are refused with the reason', async t => {
    const { sandbox, dbPath, seed } = setup(t);
    await migrate(dbPath, { logger: quiet });
    const file = path.join(sandbox.backend, 'price_history.sql');
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(file, text.replace(/\n/g, '\r\n'));
    await migrate(dbPath, { directory: sandbox.backend, logger: quiet });
    fs.writeFileSync(file, text.replace('sample_count >= 5', 'sample_count >= 2'));
    await assert.rejects(migrate(dbPath, { directory: sandbox.backend, logger: quiet }), /Migration 1 \(baseline\) was edited/);

    await seed('DROP TRIGGER mark_price_stale; ALTER TABLE builds DROP COLUMN source_url;');
    await assert.rejects(migrate(dbPath, { logger: quiet }), /missing column builds\.source_url.*missing trigger mark_price_stale/);
});

test('the site does not start on a database it cannot upgrade', async t => {
    const { sandbox, dbPath, seed } = setup(t);
    await migrate(dbPath, { logger: quiet });
    await seed("INSERT INTO _schema_migrations VALUES (99, 'future', 'x', 'x', 'x', 0)");
    await assert.rejects(sandbox.start(), /exited \(1\)[\s\S]*at schema version 99/);
});

function child(file, sandbox, args = []) {
    const process = fork(file, args, {
        silent: true, execArgv: [],
        env: createSanitizedEnv({ NODE_ENV: 'test', DB_PATH: sandbox.dbPath, ESO_TEST_SANDBOX_ROOT: sandbox.root }),
    });
    process.output = '';
    process.stdout.on('data', data => { process.output += data; });
    process.stderr.on('data', data => { process.output += data; });
    return process;
}

test('several upgrades at once apply each migration once', async t => {
    const { sandbox, all, seed, backups } = setup(t);
    await seed(OLD_DATABASE);
    const running = [1, 2, 3].map(() => child(path.join(backend, 'scripts/migrate.js'), sandbox));
    const codes = await Promise.all(running.map(async process => (await once(process, 'close'))[0]));
    assert.deepEqual(codes, [0, 0, 0], running.map(process => process.output).join('\n'));
    assert.equal(running.filter(process => process.output.includes(`(applied ${VERSIONS.join(', ')})`)).length, 1);
    assert.equal((await all(LEDGER)).length, VERSIONS.length);
    assert.equal(backups().length, 1);
});

test('an upgrade killed halfway leaves the old database, which then upgrades normally', async t => {
    const { sandbox, dbPath, all, seed } = setup(t);
    await seed(OLD_DATABASE);
    const before = await all(SCHEMA);
    const script = path.join(sandbox.root, 'killed.js');
    fs.writeFileSync(script, `
        const { withTransaction } = require(${JSON.stringify(path.join(backend, 'sqlite_writer.js'))});
        withTransaction(process.env.DB_PATH, async (run, get, all, exec) => {
            await exec("CREATE TABLE half_done (id INTEGER); DELETE FROM users;");
            process.send('halfway');
            await new Promise(resolve => setTimeout(resolve, 20000));
        });`);
    const process = child(script, sandbox);
    await once(process, 'message');
    process.kill('SIGKILL');
    await once(process, 'close');
    assert.deepEqual(await all(SCHEMA), before);
    assert.equal((await all('SELECT 1 FROM users')).length, 1);
    assert.deepEqual((await migrate(dbPath, { logger: quiet })).applied, VERSIONS);
});
