const assert = require('node:assert/strict');
const test = require('node:test');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie } = require('../test-support/session');

test('builds and requests carry the poster\'s own name, safe links and text of a sensible length', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    let cookie = '';
    const post = async (path, body) => {
        const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', Cookie: cookie } });
        cookie ||= sessionCookie(response.headers.getSetCookie());
        return { status: response.status, body: await response.json() };
    };
    await post('/api/auth/register', { username: 'Poster', email: 'poster@example.test', password: 'first password', eso_handle: '@Poster' });
    const build = { title: 'Mine', class: 'Templar', role: 'Tank', author: 'Famous Creator', source_url: 'https://example.test/guide' };
    const saved = await post('/api/builds', build);
    assert.equal(saved.status, 200);
    assert.deepEqual(await query(sandbox.dbPath, 'SELECT author, source_url FROM builds WHERE id = ?', [saved.body.build_id]), [{ author: '@Poster', source_url: 'https://example.test/guide' }]);

    for (const [change, message] of [
        [{ source_url: 'javascript:alert(1)' }, /https/], [{ source_url: 'http://example.test' }, /https/], [{ source_url: { a: 1 } }, /must be text/],
        [{ title: 'x'.repeat(101) }, /Title/], [{ title: ['x'] }, /Title must be text/], [{ description: 'x'.repeat(2001) }, /Description/],
        [{ items: Array(21).fill({}) }, /20 items/], [{ items: 'x' }, /20 items/], [{ items: [null] }, /^$|Item|item/], [{ items: [{ item_name: 'x'.repeat(301) }] }, /item_name/],
    ]) {
        const result = await post('/api/builds', { ...build, ...change });
        assert.equal(result.status, 400, JSON.stringify(change).slice(0, 80));
        assert.match(result.body.error, message);
    }

    await query(sandbox.dbPath, "INSERT OR IGNORE INTO items (game_item_id, name) VALUES (123456, 'Test Sword')");
    const request = { request_type: 'WTB', server: 'NA', game_item_id: 123456, item_name: 'Test Sword', quantity: 1, offered_gold_price: 100, delivery_notes: 'x'.repeat(500) };
    assert.equal((await post('/api/requests', request)).status, 201);
    assert.match((await post('/api/requests', { ...request, delivery_notes: 'x'.repeat(501) })).body.error, /Notes can be up to 500/);
    assert.match((await post('/api/requests', { ...request, set_name: { a: 1 } })).body.error, /Set must be text/);
});
