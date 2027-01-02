const assert = require('node:assert/strict');
const test = require('node:test');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie } = require('../test-support/session');

test('link previews show what the page shows, escaped, and nothing from suspended or missing pages', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start({ env: { FRONTEND_URL: 'https://site.test' } })}`;
    const preview = async path => { const response = await fetch(`${base}/api/share${path}`); return { status: response.status, type: response.headers.get('content-type'), html: await response.text() }; };
    await query(sandbox.dbPath, "INSERT INTO users (id, username, email, password_hash) VALUES (900, 'poster', 'p@example.test', 'x')");
    const evil = '"><script>alert(1)</script>';
    await query(sandbox.dbPath, 'INSERT INTO builds (id, user_id, title, description, class, role) VALUES (9000, 900, ?, ?, ?, ?)', [evil, 'Private-ish notes', 'Templar', 'Tank']);
    await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, item_icon, is_tradeable)
        VALUES (9000, 0, 'Head', 'Hat', 'Order''s Wrath', 'https://other.test/track.png?who=1', 1), (9000, 2, 'Chest', 'Robe', 'Order''s Wrath', 'x.svg', 0)`);
    // A two-handed weapon counts as two pieces, and the back bar on its own.
    await query(sandbox.dbPath, `INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, item_type, is_tradeable)
        VALUES (9000, 4, 'Main Hand 1', 'Bow', 'Order''s Wrath', 'Bow', 1), (9000, 12, 'Main Hand 2', 'Dagger', 'Order''s Wrath', 'Dagger', 1)`);
    const build = await preview('/builds/9000');
    assert.equal(build.status, 200);
    assert.match(build.type, /text\/html/);
    assert.ok(!build.html.includes('<script') && !build.html.includes('"><'));
    assert.match(build.html, /og:url" content="https:\/\/site\.test\/builds\/9000"/);
    assert.match(build.html, /Templar, Tank\. 4 Order&#39;s Wrath\. 3 of 4 pieces can be bought\./);
    assert.match(build.html, /og:image" content="https:\/\/site\.test\/api\/icons\/track\.png"/);
    assert.ok(!build.html.includes('other.test') && !build.html.includes('notes') && !build.html.includes('poster'));

    await query(sandbox.dbPath, "INSERT OR IGNORE INTO items (game_item_id, name, subcategory) VALUES (123457, 'Test Sword^n', 'Sword')");
    assert.match((await preview('/items/123457')).html, /og:title" content="Test Sword"[^]*Sword\. None for sale on PC North America right now\./);
    const set = (await preview("/sets/order's%20wrath")).html;
    assert.match(set, /og:title" content="Order&#39;s Wrath"/);
    assert.match(set, /Can be bought\. Crafted, or found in the open world\./);
    assert.ok(!/\|c[0-9a-f]{6}/i.test(set), 'no color codes from the game');

    await query(sandbox.dbPath, 'UPDATE users SET suspended_at = unixepoch() WHERE id = ?', [900]);
    const gone = await preview('/builds/9000');
    assert.equal(gone.status, 404);
    assert.ok(!gone.html.includes('Templar'));
    for (const path of ['/builds/1x', '/builds/99999999', '/items/0', '/sets/Nothing', '/users/900', '/constructor/1']) assert.equal((await preview(path)).status, 404, path);
});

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

test('a build can be changed by the person who made it and nobody else', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    const send = async (cookie, method, path, body) => {
        const response = await fetch(base + path, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', Cookie: cookie } });
        return { status: response.status, body: await response.json(), cookies: response.headers.getSetCookie() };
    };
    const join = async name => sessionCookie((await send('', 'POST', '/api/auth/register', { username: name, email: `${name}@example.test`, password: 'first password', eso_handle: `@${name}` })).cookies);
    const [maker, other] = [await join('Maker'), await join('Other')];
    await query(sandbox.dbPath, "UPDATE users SET role = 'admin' WHERE username = 'Other'");
    const piece = (slot_id, slot_name, set_name) => ({ slot_id, slot_name, set_name, item_type: 'Heavy Armor', armor_weight: 'Heavy', trait_name: 'Sturdy' });
    const build = { title: 'First', class: 'Templar', role: 'Tank', source_url: 'https://example.test/guide', items: [piece(0, 'Head', 'One'), piece(2, 'Chest', 'One')] };
    const id = (await send(maker, 'POST', '/api/builds', build)).body.build_id;
    const path = `/api/builds/${id}`;
    const change = { title: 'Second', description: 'Notes', class: 'Warden', role: 'Healer', items: [piece(2, 'Chest', 'Two')] };
    const read = async () => {
        const { title, description, class: kind, role, author, source_url, items } = (await send('', 'GET', path)).body.build;
        return [title, description, kind, role, author, source_url, items.map(item => [item.slot_id, item.set_name])];
    };
    const before = ['First', '', 'Templar', 'Tank', '@Maker', 'https://example.test/guide', [[0, 'One'], [2, 'One']]];

    assert.equal((await send('', 'PUT', path, change)).status, 401);
    assert.equal((await send(other, 'PUT', path, change)).status, 403, 'not even a moderator');
    assert.equal((await send(maker, 'PUT', path, { ...change, title: '' })).status, 400);
    assert.equal((await send(maker, 'PUT', path, { ...change, items: [null] })).status, 400);
    assert.deepEqual(await read(), before);

    assert.deepEqual((await send(maker, 'PUT', path, change)).body, { success: true, build_id: id });
    assert.deepEqual(await read(), ['Second', 'Notes', 'Warden', 'Healer', '@Maker', 'https://example.test/guide', [[2, 'Two']]]);

    await query(sandbox.dbPath, 'UPDATE builds SET is_curated = 1 WHERE id = ?', [id]);
    assert.equal((await send(maker, 'PUT', path, change)).status, 403, 'examples stay as they are');
    for (const wrong of ['/api/builds/999999', '/api/builds/x']) assert.equal((await send(maker, 'PUT', wrong, change)).status, 404);
});
