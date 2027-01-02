const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createSandbox, query } = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');
const { kindOf, neededEnchantment } = require('../enchantments');

test('the game\'s description and a build\'s short name become the same kind', () => {
    for (const [type, kind, ...texts] of [
        ['armor', 'magicka', 'Adds |cffffff868|r Maximum Magicka.', 'Max Magicka'],
        ['armor', 'prismatic', 'Adds 434 Maximum Magicka, 477 Maximum Health and 434 Maximum Stamina.', 'Prismatic Defense'],
        ['weapon', 'flame', 'Deals |cffffff2534|r Flame Damage.', 'Flame Damage'],
        ['weapon', 'damage', 'Increase your Weapon and Spell Damage by 348 for 5 seconds.', 'Weapon Damage', 'Berserker'],
        ['weapon', 'weakening', 'Reduce target Weapon and Spell Damage by 348 for 5 seconds.', 'Weakening'],
        ['weapon', 'crusher', 'Reduce the target\'s Armor by 1622 for 5 seconds.', 'Crusher', 'Crushing'],
        ['weapon', 'absorb magicka', 'Deals 1267 Magic Damage and restores 417 Magicka.', 'Absorb Magicka'],
        ['jewelry', 'damage', 'Adds 174 Weapon and Spell Damage and 10 Magicka Recovery.', 'Spell Damage', 'Weapon Damage'],
        ['jewelry', 'magicka recovery', 'Adds 169 Magicka Recovery.', 'Magicka Recovery'],
        ['jewelry', 'cost', 'Reduce Magicka cost of abilities by 203.', 'Reduce Cost'],
        // Not clear, so nothing is said about them.
        ['armor', null, '', 'None', 'Crusher', 'Flame Damage', 'Something new', 'Magicka or Stamina'],
        ['weapon', null, 'None', 'Flame or Shock Damage'], ['jewelry', null, 'None', 'Recovery'],
    ]) for (const text of texts) assert.equal(kindOf(type, text), kind, `${type}: ${text}`);
});

test('only a clear difference asks for another enchantment', () => {
    const needs = (slot_id, enchantment, worn, recorded = true, item_type) => neededEnchantment({ slot_id, enchantment, item_type }, { enchantment_description: worn }, recorded);
    assert.deepEqual(needs(2, 'Max Magicka', 'Adds 868 Maximum Stamina.'), { wanted: 'Max Magicka', glyph: 'Glyph of Magicka' });
    assert.equal(needs(2, 'Max Magicka', 'Adds 868 Maximum Magicka.'), null);
    assert.equal(needs(2, 'Max Magicka', 'Ajoute 868 de Magie maximale.'), null, 'another language');
    assert.equal(needs(2, 'My own words', 'Adds 868 Maximum Magicka.'), null);
    assert.deepEqual(needs(2, 'Max Health', null), { wanted: 'Max Health', glyph: 'Glyph of Health' }, 'no enchantment at all');
    assert.equal(needs(2, 'Max Health', null, false), null, 'saved before enchantments were recorded');
    assert.equal(needs(9, 'Spell Damage', 'Adds 169 Magicka Recovery.').glyph, 'Glyph of Increase Magical Harm');
    assert.equal(needs(9, 'Weapon Damage', 'Adds 169 Magicka Recovery.').glyph, 'Glyph of Increase Physical Harm');
    assert.deepEqual(needs(9, 'Reduce Cost', 'Adds 169 Magicka Recovery.'), { wanted: 'Reduce Cost', glyph: null });
    assert.equal(needs(5, 'Max Health', 'Adds 868 Maximum Stamina.', true, 'Shield').glyph, 'Glyph of Health', 'a shield is enchanted like armor');
});

test('a build page names the glyphs a character needs, with the cheapest one for sale', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    const { headers } = await signIn(base, { user_id: 1 });
    const call = async (method, path, body) => {
        const response = await fetch(base + path, { method, headers: headers(path), body: body && JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
    };
    for (const [id, name] of [[710001, 'Truly Superb Glyph of Magicka^n'], [710002, 'Superb Glyph of Magicka^n'], [710003, 'Truly Superb Glyph of Stamina']]) {
        await query(sandbox.dbPath, "INSERT INTO items (game_item_id, name, category, metadata) VALUES (?, ?, 'Glyphs', '{}')", [id, name]);
    }
    const listing = (uid, id, total_price) => ({ uid: String(uid), guild_id: '88', game_item_id: id, item_name: 'Glyph', seller_name: `@S${uid}`, total_price, quantity: 1, guild_name: 'Guild', location: 'City',
        level: 50, quality: 4, trait_id: 0, observed_at: Math.floor(Date.now() / 1000), time_remaining: 86400 });
    assert.equal((await call('POST', '/api/market/upload-scans', { lifecycle_version: 1, server: 'NA', purchases: [], observations: [listing(1, 710001, 900), { ...listing(2, 710001, 700), guild_id: '89', guild_name: 'Cheap Guild', location: 'Cheap City' }, listing(3, 710002, 5)] })).status, 200);
    const [build] = await query(sandbox.dbPath, "INSERT INTO builds (title, class, role) VALUES ('Glyphs', 'Templar', 'Tank') RETURNING id");
    for (const [slot, name] of [[0, 'Head'], [2, 'Chest'], [3, 'Shoulders'], [6, 'Waist'], [16, 'Hands']]) {
        await query(sandbox.dbPath, "INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, item_type, trait_name, enchantment) VALUES (?, ?, ?, 'x', 'Glyph Test', 'Light Armor', 'Divines', 'Max Magicka')", [build.id, slot, name]);
    }
    const worn = (slot_id, enchantment_description, trait_name = 'Divines') => ({ slot_id, game_item_id: 1, item_name: 'x', set_name: 'Glyph Test', trait_name, enchantment_description });
    const { body: { character_id } } = await call('POST', '/api/characters/upload-gear', { character_name: 'Worn', gear: [
        worn(0, 'Adds 868 Maximum Magicka.'), worn(2, 'Adds 868 Maximum Stamina.'), worn(3, ''), worn(6, 'Adds 868 Maximum Stamina.', 'Infused')] });
    await query(sandbox.dbPath, 'UPDATE characters SET level = 50 WHERE id = ?', [character_id]);
    const path = `/api/builds/${build.id}/diff/${character_id}`;
    const { body } = await call('GET', path);
    assert.equal(body.matched_count, 3, 'an enchantment never changes what counts as worn');
    assert.deepEqual(body.glyphs, [{ name: 'Truly Superb Glyph of Magicka', wanted: 'Max Magicka', slots: [2, 3], offer: { game_item_id: 710001, price: 700, location: 'Cheap City', guild_name: 'Cheap Guild' } }]);
    // This gear came without a quality, so nothing is said about it. Two steps need two materials.
    assert.deepEqual(body.materials, []);
    await query(sandbox.dbPath, "INSERT INTO items (game_item_id, name, category, metadata) VALUES (710004, 'Dreugh Wax^p', 'Materials', '{}')");
    assert.equal((await call('POST', '/api/market/upload-scans', { lifecycle_version: 1, server: 'NA', purchases: [], observations: [{ ...listing(4, 710004, 9000), item_name: 'Dreugh Wax', quantity: 2 }] })).status, 200);
    await query(sandbox.dbPath, 'UPDATE build_items SET quality = 5 WHERE build_id = ? AND slot_id IN (0, 2)', [build.id]);
    await query(sandbox.dbPath, 'UPDATE character_gear SET quality = CASE slot_id WHEN 0 THEN 3 ELSE 4 END WHERE character_id = ?', [character_id]);
    assert.deepEqual((await call('GET', path)).body.materials, [{ name: 'Elegant Lining', slots: [0], offer: null },
        { name: 'Dreugh Wax', slots: [0, 2], offer: { game_item_id: 710004, price: 4500, location: 'City', guild_name: 'Guild' } }]);
    assert.equal((await call('GET', `${path}?server=EU`)).body.glyphs[0].offer, null);
    assert.equal((await call('GET', `${path}?server=XX`)).status, 400);
    // Pieces still to get need theirs too, but one worn with another trait keeps what it has.
    const deals = async query => (await call('GET', `/api/builds/${build.id}/deals?${query}`)).body.glyphs.map(({ name, slots, offer }) => [name, slots, offer?.price]);
    assert.deepEqual(await deals(`character_id=${character_id}`), [['Truly Superb Glyph of Magicka', [16], 700]]);
    assert.deepEqual(await deals('server=NA'), [['Truly Superb Glyph of Magicka', [0, 2, 3, 6, 16], 700]]);
    await query(sandbox.dbPath, 'UPDATE characters SET level = 20 WHERE id = ?', [character_id]);
    assert.deepEqual((await call('GET', path)).body.glyphs[0], { name: 'Glyph of Magicka', wanted: 'Max Magicka', slots: [2, 3], offer: null }, 'a glyph this strong needs level 50');
});
