const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createSandbox, query } = require('../test-support/sandbox');

// Every route that takes a character ID.
const ROUTES = [
    ['GET', '/api/characters/:id/profile'],
    ['GET', '/api/character/:id'],
    ['GET', '/api/characters/:id/traits'],
    ['GET', '/api/characters/:id/trait-matches'],
    ['GET', '/api/listings/personalized/:id'],
    ['GET', '/api/watchlist/:id'],
    ['GET', '/api/watchlist/:id/alerts'],
    ['GET', '/api/trades/matches/:id'],
    ['GET', '/api/builds/BUILD/diff/:id'],
    ['GET', '/api/builds/BUILD/deals?character_id=:id'],
    ['POST', '/api/characters/:id/traits', { equipment_type: 'Dagger', trait_id: 1, research_status: 'COMPLETED' }],
    ['POST', '/api/inventory/sync', { character_id: ':id', inventory: [] }],
    ['POST', '/api/watchlist', { character_id: ':id', game_item_id: 1129, target_price: 50 }],
    ['DELETE', '/api/watchlist/:id/1129'],
    ['DELETE', '/api/characters/:id'],
];

test('character routes answer only the owner and never reveal which IDs exist', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    await query(sandbox.dbPath, "INSERT OR IGNORE INTO items (game_item_id, name) VALUES (1129, 'Privacy test item')");
    const [build] = await query(sandbox.dbPath, `INSERT INTO builds (title, class, role, author)
        VALUES ('Privacy Test Build', 'Templar', 'Tank', '@Test') RETURNING id`);

    const accounts = [];
    for (const name of ['PrivacyOwner', 'PrivacyOther']) {
        const response = await fetch(`${base}/api/auth/register`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: name, email: `${name}@example.test`, password: randomBytes(24).toString('hex') }),
        });
        assert.equal(response.status, 200);
        const { user, token } = await response.json();
        accounts.push({ id: user.id, token });
    }
    const [owner, other] = accounts;
    const addCharacter = async (userId, name) => (await query(sandbox.dbPath,
        `INSERT INTO characters (user_id, name, class, level) VALUES (?, ?, 'Templar', 50) RETURNING id`, [userId, name]))[0].id;
    const owned = await addCharacter(owner.id, 'Private Hero');
    const unowned = await addCharacter(null, 'Ownerless Hero');
    const missing = unowned + 1000;

    const call = async ([method, route, body], id, token) => {
        const url = base + route.replace('BUILD', build.id).replace(':id', id);
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(url, {
            method, headers,
            body: body && JSON.stringify(body.character_id ? { ...body, character_id: id } : body),
        });
        return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
    };

    for (const route of ROUTES) {
        const label = `${route[0]} ${route[1]}`;
        for (const id of [owned, unowned, missing]) {
            assert.equal((await call(route, id)).status, 401, `signed out: ${label}`);
        }
        const denied = await call(route, missing, other.token);
        assert.equal(denied.status, 404, `missing: ${label}`);
        for (const id of [owned, unowned]) {
            assert.deepEqual(await call(route, id, other.token), denied, `not the owner: ${label}`);
        }
        const allowed = await call(route, owned, owner.token);
        assert.equal(allowed.status, 200, `owner: ${label}: ${JSON.stringify(allowed.body)}`);
        assert.match(allowed.cache, /no-store/, `not cached: ${label}`);
    }
    assert.equal((await query(sandbox.dbPath, 'SELECT id FROM characters WHERE id = ?', [unowned])).length, 1);
});

test('trade matches only name your own characters', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    const login = await fetch(`${base}/api/dev/bypass-login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: 1 }),
    }).then(r => r.json());
    await query(sandbox.dbPath, "INSERT OR IGNORE INTO items (game_item_id, name) VALUES (1129, 'Privacy test item')");
    const ids = [];
    for (const [userId, name] of [[1, 'Seeker'], [1, 'My Mule'], [2, 'Stranger']]) {
        ids.push((await query(sandbox.dbPath, `INSERT INTO characters (user_id, name, class, level)
            VALUES (?, ?, 'Templar', 50) RETURNING id`, [userId, name]))[0].id);
    }
    await query(sandbox.dbPath, 'INSERT INTO knowledge (character_id, game_item_id, is_known) VALUES (?, 1129, 0)', [ids[0]]);
    for (const id of ids.slice(1)) {
        await query(sandbox.dbPath, 'INSERT INTO user_inventory (character_id, game_item_id, quantity) VALUES (?, 1129, 2)', [id]);
    }
    const matches = await fetch(`${base}/api/trades/matches/${ids[0]}`, {
        headers: { Authorization: `Bearer ${login.token}` },
    }).then(r => r.json());
    assert.deepEqual(matches.map(match => match.matching_character_name), ['My Mule']);
});

test('a new character route cannot skip the ownership check', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const routes = source.match(/^app\.\w+\("[^"]*(?::character_id|\/characters\/:id)[^\n]*/gm);
    assert.ok(routes.length >= 12);
    for (const route of routes) assert.match(route, /ownCharacterFromPath/, route);
});
