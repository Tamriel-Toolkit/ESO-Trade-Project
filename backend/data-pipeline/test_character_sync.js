const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createSandbox, query } = require('../test-support/sandbox');
const { DEFAULT_ROWS } = require('../trait_research');

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start()}`;
    const account = async name => {
        const response = await fetch(`${base}/api/auth/register`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: name, email: `${name}@example.test`, password: randomBytes(24).toString('hex') }),
        });
        assert.equal(response.status, 200);
        const { user, token } = await response.json();
        const call = async (method, path, body) => {
            const result = await fetch(base + path, {
                method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body),
            });
            return { status: result.status, body: await result.json() };
        };
        return { id: user.id, call };
    };
    return { sandbox, account };
}

const upload = rows => rows.map(([crafting_type, equipment_type, trait_id, trait_name]) =>
    ({ crafting_type, equipment_type, trait_id, trait_name, research_status: 'COMPLETED' }));

test('adding a character never takes one from another account', async t => {
    const { account } = await fixture(t);
    const owner = await account('SyncOwner');
    const other = await account('SyncOther');
    const added = await owner.call('POST', '/api/characters', { name: 'Taken Name', class: 'Templar', level: 40 });
    assert.equal(added.status, 200);
    await owner.call('POST', '/api/characters/upload-gear', { character_name: 'Taken Name', gear: [{ slot_id: 0, item_name: 'Private Hat' }] });

    const attempt = await other.call('POST', '/api/characters', { name: 'Taken Name', class: 'Warden' });
    assert.equal(attempt.status, 409);
    assert.deepEqual((await other.call('GET', '/api/characters')).body.characters, []);
    const [kept] = (await owner.call('GET', '/api/characters')).body.characters;
    assert.equal(kept.class, 'Templar');
    assert.equal((await owner.call('GET', `/api/characters/${kept.id}/profile`)).body.gear[0].item_name, 'Private Hat');
    // The owner can still update it.
    assert.equal((await owner.call('POST', '/api/characters', { name: 'Taken Name', class: 'Templar', level: 50 })).body.character.level, 50);
});

test('a gear upload clears slots that are now empty', async t => {
    const { account } = await fixture(t);
    const owner = await account('SyncGear');
    const send = async gear => (await owner.call('POST', '/api/characters/upload-gear', { character_name: 'Gear Hero', gear })).body.character_id;
    const id = await send([{ slot_id: 0, item_name: 'Old Hat' }, { slot_id: 5, item_name: 'Old Shield' }]);
    await send([{ slot_id: 0, item_name: 'New Hat' }]);
    const worn = async () => Object.values((await owner.call('GET', `/api/characters/${id}/profile`)).body.gear).map(item => item.item_name);
    assert.deepEqual(await worn(), ['New Hat']);
    await send([]);
    assert.deepEqual(await worn(), ['New Hat'], 'an empty upload means nothing was read, not that everything came off');
});

test('research has one row per trait before and after a sync', async t => {
    const { sandbox, account } = await fixture(t);
    const owner = await account('SyncResearch');
    const { character } = (await owner.call('POST', '/api/characters', { name: 'Research Hero' })).body;
    const research = async () => (await owner.call('GET', `/api/characters/${character.id}/traits`)).body;
    // Defaults written by an older version, before any sync.
    await query(sandbox.dbPath, `INSERT INTO character_trait_research (character_id, crafting_type, equipment_type, trait_id, trait_name)
        VALUES (?, 'Blacksmithing', 'Battleaxe', 25, 'Nirnhoned'), (?, 'Jewelry', 'Ring', 25, 'Nirnhoned')`, [character.id, character.id]);
    const fresh = await research();
    assert.equal(fresh.total_traits, 324);
    assert.ok(fresh.traits.some(row => row.equipment_type === 'Ring' && row.trait_name === 'Protective'));
    assert.ok(!fresh.traits.some(row => row.crafting_type === 'Jewelry' && row.trait_name === 'Nirnhoned'));

    // Another client may use different line names. A full sync replaces the defaults.
    const renamed = DEFAULT_ROWS.map(([craft, line, ...rest]) => [craft, line === 'Pauldron' ? 'Pauldrons' : line, ...rest]);
    await owner.call('POST', '/api/characters/upload-traits', { character_name: 'Research Hero', traits: upload(renamed) });
    const synced = await research();
    assert.equal(synced.total_traits, 324);
    assert.equal(synced.completion_percentage, 100);

    // A partial sync changes only what it names.
    await owner.call('POST', '/api/characters/upload-traits', { character_name: 'Research Hero', traits: [{ ...upload(renamed)[0], research_status: 'RESEARCHING' }] });
    const partial = await research();
    assert.deepEqual([partial.total_traits, partial.total_researching], [324, 1]);
});

test('items to research are matched by type, not by words in the name', async t => {
    const { sandbox, account } = await fixture(t);
    const owner = await account('SyncMatches');
    const { character } = (await owner.call('POST', '/api/characters', { name: 'Shopper' })).body;
    const items = [
        [990001, 'Tempering Alloy', { type: 41, equip_type: 0, weapon_type: 0, armor_type: 0 }, 31, 10],
        [990002, 'Glittering Goad Epaulets', { type: 2, equip_type: 4, weapon_type: 0, armor_type: 1 }, 18, 20],
        [990003, 'Plain Greatsword', { type: 1, equip_type: 6, weapon_type: 4, armor_type: 0 }, 3, 30],
        [990004, 'Heirloom', { type: 2, equip_type: 12, weapon_type: 0, armor_type: 0 }, 31, 400],
        [990005, 'Better Heirloom', { type: 2, equip_type: 12, weapon_type: 0, armor_type: 0 }, 31, 300],
        [990006, 'Old Ward', { type: 2, equip_type: 7, weapon_type: 14, armor_type: 0 }, 16, 50],
    ];
    for (const [id, name, raw, trait, price] of items) {
        await query(sandbox.dbPath, 'INSERT INTO items (game_item_id, name, metadata) VALUES (?, ?, ?)', [id, name, JSON.stringify({ raw })]);
        await query(sandbox.dbPath, `INSERT INTO guild_trader_listings (game_item_id, item_name, price, total_price, quantity, guild_name, location, seller_name, server, trait_id, quality, level, discovered_at)
            VALUES (?, ?, ?, ?, 1, 'Test Guild', 'Rawl''kha', '@Seller', 'NA', ?, 2, 50, CURRENT_TIMESTAMP)`, [id, name, price, price, trait]);
    }
    const { body } = await owner.call('GET', `/api/characters/${character.id}/trait-matches?server=NA&limit_per_trait=1`);
    const found = body.matches.filter(match => match.cheapest_listing).map(match => [match.equipment_type, match.trait_name, match.cheapest_listing.item_name, match.cheapest_price]);
    assert.deepEqual(found.sort(), [
        ['Epaulets', 'Divines', 'Glittering Goad Epaulets', 20],
        ['Greatsword', 'Precise', 'Plain Greatsword', 30],
        ['Ring', 'Bloodthirsty', 'Better Heirloom', 300],
        ['Shield', 'Infused', 'Old Ward', 50],
    ]);
    assert.equal(body.available_matches_count, 4);
    assert.equal(body.estimated_total_cost, 400);
    const eu = await owner.call('GET', `/api/characters/${character.id}/trait-matches?server=EU`);
    assert.equal(eu.body.available_matches_count, 0);
});

test('a profile lists every slot in order with the piece the game says is worn there', async t => {
    const { account } = await fixture(t);
    const owner = await account('SyncSlots');
    // Game slot numbers: legs 8, feet 9, rings 11 and 12, hands 16, back bar 20.
    const gear = [[8, 'Greaves'], [9, 'Sabatons'], [11, 'First Ring'], [12, 'Second Ring'], [16, 'Gauntlets'], [20, 'Back Bow']];
    const { character_id } = (await owner.call('POST', '/api/characters/upload-gear', {
        character_name: 'Slot Hero', gear: gear.map(([slot_id, item_name]) => ({ slot_id, item_name })) })).body;
    const { slots } = (await owner.call('GET', `/api/characters/${character_id}/profile`)).body;
    assert.equal(slots.length, 14);
    assert.deepEqual(slots.filter(slot => slot.item).map(slot => [slot.name, slot.item.item_name]), [
        ['Hands', 'Gauntlets'], ['Legs', 'Greaves'], ['Feet', 'Sabatons'], ['Ring 1', 'First Ring'], ['Ring 2', 'Second Ring'], ['Back bar', 'Back Bow']]);
});
