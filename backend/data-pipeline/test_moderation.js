const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie } = require('../test-support/session');

async function site(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    async function person(name) {
        let cookie = '';
        const call = async (method, url, body) => {
            const response = await fetch(base + url, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', Cookie: cookie } });
            const set = response.headers.getSetCookie();
            if (url !== '/api/auth/delete' && set.length) cookie = sessionCookie(set);
            return { status: response.status, body: await response.json() };
        };
        const account = { username: name, email: `${name}@example.test`, password: 'first password', eso_handle: `@${name}` };
        if (name) assert.equal((await call('POST', '/api/auth/register', account)).status, 200);
        return { get: url => call('GET', url), post: (url, body) => call('POST', url, body), patch: url => call('PATCH', url), del: url => call('DELETE', url),
            signIn: () => call('POST', '/api/auth/login', { usernameOrEmail: name, password: 'first password' }) };
    }
    const db = (sql, params) => query(sandbox.dbPath, sql, params);
    const choose = (...args) => execFileSync(process.execPath, [path.join(__dirname, '../scripts/moderator.js'), ...args],
        { env: { ...process.env, NODE_ENV: 'test', DB_PATH: sandbox.dbPath, ESO_TEST_SANDBOX_ROOT: sandbox.root }, stdio: 'pipe', encoding: 'utf8' });
    await db("INSERT OR IGNORE INTO items (game_item_id, name) VALUES (123456, 'Test Sword')");
    return { person, db, choose, sandbox };
}
const BUILD = { title: 'Bad build', class: 'Templar', role: 'Tank', description: 'Rude words' };
const REQUEST = { request_type: 'WTB', server: 'NA', game_item_id: 123456, item_name: 'Test Sword', quantity: 1, offered_gold_price: 100, delivery_notes: 'Private note' };

test('reports reach moderators only, and a decision is recorded', async t => {
    const { person, db, choose } = await site(t);
    const [poster, reader, boss, guest] = [await person('Poster'), await person('Reader'), await person('Boss'), await person('')];
    const id = (await poster.post('/api/builds', BUILD)).body.build_id;
    const request = (await poster.post('/api/requests', REQUEST)).body.request_id;
    const report = { kind: 'build', id, reason: 'offensive', details: ' The description ' };

    assert.equal((await guest.post('/api/reports', report)).status, 401);
    assert.match((await poster.post('/api/reports', report)).body.error, /your own/);
    for (const change of [{ kind: 'users' }, { kind: 'toString' }, { id: '1' }, { id: -1 }, { reason: 'dislike' }, { details: 'x'.repeat(501) }, { details: {} }]) {
        assert.equal((await reader.post('/api/reports', { ...report, ...change })).status, 400, JSON.stringify(change).slice(0, 60));
    }
    assert.equal((await reader.post('/api/reports', { ...report, id: 99999 })).status, 404);
    const [example] = await db('SELECT id FROM builds WHERE is_curated = 1 LIMIT 1');
    assert.equal((await reader.post('/api/reports', { ...report, id: example.id })).status, 400);
    for (let i = 0; i < 2; i++) assert.equal((await reader.post('/api/reports', report)).status, 201);
    assert.equal((await reader.post('/api/reports', { kind: 'request', id: request, reason: 'spam' })).status, 201);

    // Everyone who isn't a moderator gets the same answer, whatever they try.
    for (const who of [guest, reader, poster, boss]) {
        assert.equal((await who.get('/api/moderation')).status, 404);
        assert.equal((await who.post('/api/moderation/decide', { kind: 'build', id, action: 'remove' })).status, 404);
        assert.equal((await who.post('/api/moderation/accounts', { username: 'Poster', suspended: true })).status, 404);
    }
    assert.match(choose('add', '@boss'), /can now review/);
    assert.throws(() => choose('add', 'Nobody'), /No account/);

    const { items } = (await boss.get('/api/moderation')).body;
    assert.equal(items.length, 2);
    assert.deepEqual([items[0].title, items[0].text, items[0].owner, items[0].reports.map(r => [r.reporter, r.reason, r.details])],
        ['Bad build', 'Rude words', 'Poster', [['Reader', 'offensive', 'The description']]]);
    assert.ok(!JSON.stringify(items).includes('@example.test'));

    assert.equal((await boss.post('/api/moderation/decide', { kind: 'request', id: request, action: 'keep' })).status, 200);
    assert.equal((await boss.post('/api/moderation/decide', { kind: 'build', id, action: 'remove', note: 'Rude' })).status, 200);
    assert.equal((await boss.post('/api/moderation/decide', { kind: 'build', id, action: 'remove' })).status, 404);
    assert.equal((await boss.post('/api/moderation/decide', { kind: 'build', id: example.id, action: 'remove' })).status, 400);
    assert.equal((await guest.get(`/api/builds/${id}`)).status, 404);
    assert.equal((await guest.get(`/api/requests/${request}`)).status, 200);
    // A decided report can't be sent again by the same person.
    await reader.post('/api/reports', { kind: 'request', id: request, reason: 'spam' });
    const after = (await boss.get('/api/moderation')).body;
    assert.deepEqual(after.items, []);
    assert.deepEqual(after.log.map(l => [l.action, l.kind, l.moderator, l.username, l.note]),
        [['remove', 'build', 'Boss', 'Poster', 'Rude'], ['keep', 'request', 'Boss', 'Poster', null], ['add-moderator', null, null, 'Boss', null]]);

    // Deleting someone else's build from its own page is recorded too.
    const second = (await poster.post('/api/builds', BUILD)).body.build_id;
    assert.equal((await reader.del(`/api/builds/${second}`)).status, 403);
    assert.equal((await boss.del(`/api/builds/${second}`)).status, 200);
    assert.equal((await boss.get('/api/moderation')).body.log[0].content_id, second);
});

test('a suspended account is locked out and hidden until it is restored', async t => {
    const { person, db, choose } = await site(t);
    const [bad, reader, boss, guest] = [await person('Bad'), await person('Reader'), await person('Boss'), await person('')];
    choose('add', 'Boss');
    const first = (await bad.post('/api/builds', BUILD)).body.build_id;
    const second = (await bad.post('/api/builds', { ...BUILD, title: 'Hidden build' })).body.build_id;
    const request = (await bad.post('/api/requests', REQUEST)).body.request_id;
    const claimed = (await reader.post('/api/requests', REQUEST)).body.request_id;
    assert.equal((await bad.patch(`/api/requests/${claimed}/claim`)).status, 200);
    const { secret } = (await bad.post('/api/upload-keys')).body;
    assert.match(secret, /^upload_/);

    assert.equal((await boss.post('/api/moderation/decide', { kind: 'build', id: first, action: 'keep', suspend: true })).status, 400);
    assert.equal((await boss.post('/api/moderation/decide', { kind: 'build', id: first, action: 'remove', suspend: true, note: 'Spam' })).status, 200);
    assert.equal((await bad.get('/api/auth/me')).status, 401);
    const signIn = await bad.signIn();
    assert.deepEqual([signIn.status, signIn.body.error], [403, 'This account is suspended.']);
    assert.deepEqual(await db('SELECT COUNT(*) AS n FROM upload_keys'), [{ n: 0 }]);
    assert.equal((await guest.get(`/api/builds/${second}`)).status, 404);
    assert.equal((await guest.get('/api/builds?search=hidden')).body.total, 0);
    assert.equal((await guest.get(`/api/requests/${request}`)).status, 404);
    assert.equal((await guest.get('/api/requests/stats')).body.total_open, 1);
    assert.equal((await reader.patch(`/api/requests/${request}/claim`)).status, 409);
    assert.equal((await reader.get(`/api/requests/${claimed}`)).body.status, 'OPEN');
    assert.throws(() => choose('add', 'Bad'), /suspended/);

    assert.match((await boss.post('/api/moderation/accounts', { username: 'Boss', suspended: true })).body.error, /Moderators/);
    assert.equal((await boss.post('/api/moderation/accounts', { username: 'Nobody', suspended: true })).status, 404);
    assert.deepEqual((await boss.get('/api/moderation')).body.suspended.map(u => u.username), ['Bad']);
    assert.equal((await boss.post('/api/moderation/accounts', { username: '@bad', suspended: false })).status, 200);
    assert.equal((await bad.signIn()).status, 200);
    assert.equal((await guest.get(`/api/builds/${second}`)).status, 200);
    assert.deepEqual((await boss.get('/api/moderation')).body.log.map(l => l.action), ['restore', 'suspend', 'remove', 'add-moderator']);

    // The log outlives the accounts in it, without their names.
    assert.equal((await bad.post('/api/auth/delete', { password: 'first password' })).status, 200);
    assert.deepEqual((await boss.get('/api/moderation')).body.log.map(l => l.username), [null, null, null, 'Boss']);
});
