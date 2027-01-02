const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie } = require('../test-support/session');

test('a build can only hold pieces its sets have', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    let id = 880000;
    const add = (set, equip_type, armor_type = 0, weapon_type = 0) => query(sandbox.dbPath, 'INSERT INTO items (game_item_id, name, metadata) VALUES (?, ?, ?)',
        [++id, `Piece ${id}`, JSON.stringify({ set: { name: set }, raw: { equip_type, armor_type, weapon_type } })]);
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    await add('Snow Treaders', 10, 1);
    await add('Agility', 2); await add('Agility', 12);
    await add('Thunderous Volley', 6, 0, 8);
    await add("Order's Wrath", 1, 1); // One piece of a five-piece set is a gap in the catalog, not a limit.

    const { sets } = await (await fetch(`${base}/api/sets`)).json();
    const only = name => sets.find(set => set.name === name).only;
    assert.deepEqual(only('Snow Treaders'), { slots: ['feet'], weapons: [] });
    assert.deepEqual(sets.find(set => set.name === 'Snow Treaders').allowed_weights, ['Light']);
    assert.deepEqual(only('Agility'), { slots: ['neck', 'ring'], weapons: [] });
    assert.deepEqual(only('Perfected Thunderous Volley'), { slots: [], weapons: ['Bow'] });
    assert.equal(only("Order's Wrath"), undefined);
    assert.deepEqual(only('Balorgh'), { slots: ['head', 'shoulders'], weapons: [] }, 'not in the catalog, but a monster set');
    assert.deepEqual(only('Oakensoul Ring').weapons, [], 'no mythic is a weapon');
    assert.equal(only('Void Bash').slots.length, 0, 'not in the catalog, but an arena weapon');

    let cookie = '';
    const post = async (path, body) => {
        const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', Cookie: cookie } });
        cookie ||= sessionCookie(response.headers.getSetCookie());
        return { status: response.status, error: (await response.json()).error };
    };
    await post('/api/auth/register', { username: 'Maker', email: 'maker@example.test', password: 'first password', eso_handle: '@Maker' });
    const save = (...pieces) => post('/api/builds', { title: 'Mine', class: 'Templar', role: 'Tank',
        items: pieces.map(([slot_id, slot_name, set_name, weapon_type]) => ({ slot_id, slot_name, set_name, weapon_type })) });
    assert.equal((await save([8, 'Feet', 'Snow Treaders'], [9, 'Ring 1', 'Agility'], [11, 'Ring 2', 'Agility'], [12, 'Main Hand 2', 'Thunderous Volley', 'Bow'], [3, 'Shoulders', 'Balorgh'], [2, 'Chest', "Order's Wrath"], [6, 'Waist', 'My own set'])).status, 200);
    for (const [piece, message] of [
        [[8, 'Feet', 'Balorgh'], 'Balorgh has no piece for this slot: Feet.'], [[4, 'Main Hand 1', 'Balorgh', 'Dagger'], 'Balorgh has no weapons.'],
        [[0, 'Head', 'Snow Treaders'], 'Snow Treaders has no piece for this slot: Head.'], [[4, 'Main Hand 1', 'Thunderous Volley', 'Dagger'], 'Thunderous Volley has no dagger.'],
    ]) assert.deepEqual(await save([2, 'Chest', "Order's Wrath"], piece), { status: 400, error: message });
});

test('every set has a kind that fits it: a mythic is a single piece', () => {
    for (const set of require('../eso_sets.json')) {
        if (set.category === 'Mythic') assert.ok(set.bonuses.every(bonus => bonus.startsWith('(1 item)')), set.name);
    }
});
