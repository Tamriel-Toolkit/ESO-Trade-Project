const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie, signIn } = require('../test-support/session');
const { allowedOrigins, hashSecret } = require('../sessions');

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    const call = async (method, path, headers = {}, body) => {
        const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
        return { status: response.status, headers: response.headers, body: await response.json() };
    };
    return { sandbox, base, call };
}

test('website addresses are exact, and production needs one on https', () => {
    for (const bad of ['', undefined, 'http://market.test', 'https://market.test/', 'https://market.test/app', 'market.test', '*']) {
        assert.throws(() => allowedOrigins(bad, true), /FRONTEND_URL/, String(bad));
    }
    const production = allowedOrigins('https://market.test', true);
    assert.equal(production('https://market.test'), true);
    for (const other of ['http://localhost:5173', 'https://market.test.evil.test', 'https://evil.test', 'http://market.test', 'null']) assert.equal(production(other), false, other);
    const local = allowedOrigins('', false);
    assert.equal(local('http://localhost:5173'), true);
    assert.equal(local('http://localhost.evil.test'), false);
});

test('signing in keeps the session out of the page and stores only its hash', async t => {
    const { sandbox, base, call } = await fixture(t);
    const { user } = await signIn(base, { username: 'SessionOwner' });
    const login = await call('POST', '/api/dev/bypass-login', { 'X-ESO-CSRF': '1' }, { user_id: user.id });
    const cookie = sessionCookie(login.headers.getSetCookie());
    const secret = cookie.split('=')[1];
    assert.ok(!JSON.stringify(login.body).includes(secret));
    assert.deepEqual(Object.keys(login.body.user).filter(key => /token|key|hash/.test(key)), []);
    const stored = await query(sandbox.dbPath, 'SELECT token FROM sessions');
    assert.ok(stored.some(row => row.token === hashSecret(secret)) && stored.every(row => /^[a-f0-9]{64}$/.test(row.token)));
    // Neither the stored hash nor the session in a header signs anyone in.
    for (const headers of [{ Cookie: `eso_session=${hashSecret(secret)}` }, { Authorization: `Bearer ${secret}` }, { 'X-Auth-Token': secret }]) {
        assert.equal((await call('GET', '/api/auth/me', headers)).status, 401);
    }
    // Signing in again ends the session it replaces, and signing out ends the current one.
    const again = await call('POST', '/api/dev/bypass-login', { 'X-ESO-CSRF': '1', Cookie: cookie }, { user_id: user.id });
    assert.equal((await call('GET', '/api/auth/me', { Cookie: cookie })).status, 401);
    const current = { Cookie: sessionCookie(again.headers.getSetCookie()), 'X-ESO-CSRF': '1' };
    assert.equal((await call('GET', '/api/auth/me', current)).status, 200);
    const out = await call('POST', '/api/auth/logout', current);
    assert.match(out.headers.getSetCookie()[0], /^eso_session=;.*Expires=Thu, 01 Jan 1970/);
    assert.equal((await call('GET', '/api/auth/me', current)).status, 401);
});

test('another website cannot read or change anything with a visitor\u2019s cookie', async t => {
    const { base, call } = await fixture(t);
    const { session: { Cookie } } = await signIn(base, { username: 'CsrfOwner' });
    const site = 'http://localhost:5173';
    const evil = 'https://evil.test';
    const search = { name: 'Mine', filter_params: { search: 'ring' } };
    for (const [headers, status] of [
        [{ Cookie }, 403], [{ Cookie, Origin: site }, 403], [{ Cookie, Origin: evil, 'X-ESO-CSRF': '1' }, 403], [{ Cookie, Origin: 'null', 'X-ESO-CSRF': '1' }, 403],
    ]) {
        for (const [method, path, body] of [['POST', '/api/auth/logout'], ['POST', '/api/upload-keys'], ['POST', '/api/saved-searches', search], ['DELETE', '/api/builds/1'], ['PATCH', '/api/requests/1/claim']]) {
            assert.equal((await call(method, path, headers, body)).status, status, `${method} ${path} ${JSON.stringify(headers)}`);
        }
    }
    assert.equal((await call('POST', '/api/auth/login', { Origin: evil }, { usernameOrEmail: 'a', password: 'b' })).status, 403, 'nor sign a visitor in');
    assert.equal((await call('GET', '/api/auth/me', { Cookie, Origin: evil })).status, 403);
    assert.equal((await call('GET', '/api/auth/me', { Cookie })).status, 200, 'the refused sign-out changed nothing');
    assert.ok((await call('POST', '/api/saved-searches', { Cookie, Origin: site, 'X-ESO-CSRF': '1' }, search)).status < 300);
    // The browser asks first, and only our own website gets a yes.
    const ask = origin => fetch(`${base}/api/builds`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'x-eso-csrf' } });
    assert.equal((await ask(site)).headers.get('access-control-allow-origin'), site);
    assert.equal((await ask(evil)).headers.get('access-control-allow-origin'), null);
    assert.doesNotMatch((await ask(site)).headers.get('access-control-allow-headers'), /authorization/i);
});

test('an upload key uploads and does nothing else', async t => {
    const { sandbox, base, call } = await fixture(t);
    const owner = await signIn(base, { username: 'KeyOwner' });
    const other = await signIn(base, { username: 'KeyOther' });
    const gear = { character_name: 'Key Hero', gear: [{ slot_id: 0, item_name: 'Hat' }] };
    const sent = await call('POST', '/api/characters/upload-gear', owner.upload, gear);
    assert.equal(sent.status, 200);
    assert.equal((await query(sandbox.dbPath, 'SELECT user_id FROM characters WHERE id = ?', [sent.body.character_id]))[0].user_id, owner.user.id);
    for (const [method, path, body] of [
        ['GET', '/api/auth/me'], ['GET', `/api/characters/${sent.body.character_id}/profile`], ['POST', '/api/characters', { name: 'New' }],
        ['DELETE', `/api/characters/${sent.body.character_id}`], ['POST', '/api/builds', { title: 'x', class: 'Templar', role: 'Tank', items: [{}] }],
        ['POST', '/api/requests', { request_type: 'WTB' }], ['POST', '/api/saved-searches', { name: 'x' }], ['GET', '/api/upload-keys'], ['POST', '/api/upload-keys'],
        ['POST', '/api/characters/sync', { name: 'New' }], ['POST', '/api/inventory/sync', { character_id: sent.body.character_id }],
    ]) assert.equal((await call(method, path, owner.upload, body)).status, 401, `${method} ${path}`);
    assert.deepEqual((await call('GET', '/api/characters', owner.upload)).body.characters, []);
    // The uploader asks whose key it has.
    assert.deepEqual((await call('GET', '/api/upload-keys/current', owner.upload)).body, { success: true, account: owner.user.id });
    assert.equal((await call('GET', '/api/upload-keys/current', owner.session)).status, 401);

    // Gear can say who the character is. Without that, what is known stays.
    const hero = async () => (await query(sandbox.dbPath, "SELECT class, level, alliance, master_crafter_unlocked AS crafter FROM characters WHERE name = 'Key Hero'"))[0];
    const described = { ...gear, class: 'Templar', level: 42, alliance: 3, master_crafter: 1 };
    assert.equal((await call('POST', '/api/characters/upload-gear', owner.upload, described)).status, 200);
    assert.equal((await call('POST', '/api/characters/upload-gear', owner.upload, gear)).status, 200);
    assert.deepEqual(await hero(), { class: 'Templar', level: 42, alliance: 3, crafter: 1 });
    for (const wrong of [{ class: 'Bard' }, { level: 51 }, { alliance: 4 }, { master_crafter: 2 }]) {
        assert.equal((await call('POST', '/api/characters/upload-gear', owner.upload, { ...described, ...wrong })).status, 400, JSON.stringify(wrong));
    }
    assert.equal((await call('POST', '/api/characters/upload-gear', other.upload, { ...described, class: 'Warden' })).status, 403);
    assert.deepEqual(await hero(), { class: 'Templar', level: 42, alliance: 3, crafter: 1 });
    // A website session is refused on every upload route.
    for (const path of ['/api/market/upload-scans', '/api/characters/upload-gear', '/api/characters/upload-traits']) {
        const refused = await call('POST', path, owner.session, gear);
        assert.deepEqual([refused.status, refused.body.code], [401, 'UPLOAD_KEY_REQUIRED']);
    }

    const list = async session => (await call('GET', '/api/upload-keys', session)).body.keys;
    const [key] = await list(owner.session);
    assert.ok(key.last_used_at && Math.abs(key.expires_at - Date.now() / 1000 - 90 * 86400) < 60);
    assert.deepEqual(Object.keys(key).sort(), ['created_at', 'expires_at', 'id', 'last_used_at'], 'the key itself is shown only once');
    const [saved] = await query(sandbox.dbPath, 'SELECT key_hash FROM upload_keys WHERE id = ?', [key.id]);
    assert.equal(saved.key_hash, hashSecret(owner.secret));
    // Someone else's key can't be changed.
    assert.equal((await call('POST', `/api/upload-keys/${key.id}/replace`, other.session)).status, 404);
    assert.equal((await call('DELETE', `/api/upload-keys/${key.id}`, other.session)).status, 404);

    const works = async secret => (await call('POST', '/api/characters/upload-gear', { Authorization: `Bearer ${secret}` }, gear)).status;
    const replaced = await call('POST', `/api/upload-keys/${key.id}/replace`, owner.session);
    assert.deepEqual([await works(owner.secret), await works(replaced.body.secret)], [401, 200]);
    await query(sandbox.dbPath, 'UPDATE upload_keys SET expires_at = unixepoch() - 1 WHERE id = ?', [key.id]);
    assert.equal(await works(replaced.body.secret), 401, 'expired');
    const fresh = [];
    for (let i = 0; i < 5; i++) fresh.push(await call('POST', '/api/upload-keys', owner.session));
    assert.ok(fresh.every(result => result.status === 201), 'expired keys do not count');
    assert.equal((await call('POST', '/api/upload-keys', owner.session)).status, 409);
    assert.equal(await works(fresh[0].body.secret), 200);
    assert.equal((await call('DELETE', `/api/upload-keys/${fresh[0].body.key.id}`, owner.session)).status, 200);
    assert.equal(await works(fresh[0].body.secret), 401, 'removed');
    // Signing out of the website leaves the watcher working.
    await call('POST', '/api/auth/logout', owner.session);
    assert.equal(await works(fresh[1].body.secret), 200);
    // Keys never reach the server's output.
    assert.ok(![owner.secret, replaced.body.secret, fresh[0].body.secret].some(secret => sandbox.logs.includes(secret)));
});

test('an older database starts, and its sessions and account keys stop working', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    // Early versions required an api_token on every account.
    await query(sandbox.dbPath, `CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL, eso_handle TEXT, api_token TEXT UNIQUE NOT NULL, role TEXT DEFAULT 'user', created_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
    await query(sandbox.dbPath, `CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL)`);
    await query(sandbox.dbPath, `INSERT INTO users (id, username, email, password_hash, api_token) VALUES (50, 'Early', 'early@example.test', ?, 'api_key_old'), (51, 'Unhashed', 'unhashed@example.test', 'plain', 'api_key_two')`,
        [require('../password_helpers').hashPassword('EarlyPassword123!')]);
    await query(sandbox.dbPath, "INSERT INTO sessions (token, user_id, expires_at) VALUES ('session_50_old', 50, '2099-01-01T00:00:00Z')");
    const start = async () => `http://127.0.0.1:${await sandbox.start()}`;
    let base = await start();
    for (const headers of [{ Authorization: 'Bearer api_key_old' }, { Authorization: 'Bearer session_50_old' }, { Cookie: 'eso_trade_token=session_50_old' }, { Cookie: 'eso_session=session_50_old' }]) {
        assert.equal((await fetch(`${base}/api/auth/me`, { headers })).status, 401);
    }
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT token FROM sessions'), []);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1' }, body: '{"usernameOrEmail":"Early","password":"EarlyPassword123!"}' });
    assert.equal(login.status, 200, 'the password still works');
    const { session, upload } = await signIn(base, { username: 'NewAccount' });
    assert.ok((await query(sandbox.dbPath, 'SELECT api_token FROM users')).every(row => /^unused-/.test(row.api_token)));

    await sandbox.stop();
    base = await start();
    assert.equal((await fetch(`${base}/api/auth/me`, { headers: session })).status, 200, 'new sessions survive a restart');
    const sent = await fetch(`${base}/api/characters/upload-gear`, { method: 'POST', headers: upload, body: '{"character_name":"Upgrade Hero","gear":[]}' });
    assert.equal(sent.status, 200, 'so do upload keys');
});
