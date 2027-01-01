const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, query } = require('../test-support/sandbox');
const { signIn } = require('../test-support/session');

// Bigger than a JavaScript number can hold, and differing only in the last digit.
const ANN = '8796093022208000001';
const BEA = '8796093022208000002';
const TIME = 1790000000;

async function fixture(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const base = `http://127.0.0.1:${await sandbox.start({ env: { RATE_LIMIT_MAX_UPLOADS: '1000' } })}`;
    const sql = (text, params) => query(sandbox.dbPath, text, params);
    const person = async name => {
        const { user, headers } = await signIn(base, { username: name });
        const call = async (method, path, body) => {
            const response = await fetch(base + path, { method, headers: headers(path), body: body && JSON.stringify(body) });
            return { status: response.status, body: await response.json() };
        };
        const upload = (path, body) => call('POST', `/api/characters/upload-${path}`, body);
        return {
            id: user.id, call, upload,
            roster: (characters, changes) => upload('roster', { account: '@ann.test', server: 'NA', captured_at: TIME, characters, ...changes }),
            gear: (character_id, item_name, changes) => upload('gear', { account: '@Ann.Test', server: 'NA', character_id, character_name: 'Ann', gear: [{ slot_id: 0, item_name }], ...changes }),
            accounts: async () => (await call('GET', '/api/game-accounts')).body,
            names: async () => (await call('GET', '/api/characters')).body.characters.map(character => character.name).sort(),
        };
    };
    return { sandbox, base, sql, person };
}
const character = (id, name, changes) => ({ id, name, class: 'Templar', level: 50, alliance: 2, ...changes });

test('signing up needs an ESO account name, which is never made up or cut short', async t => {
    const { base } = await fixture(t);
    const register = async (username, eso_handle) => {
        const response = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1' },
            body: JSON.stringify({ username, email: `${username}@example.test`, password: 'first password', eso_handle }) });
        return { status: response.status, body: await response.json() };
    };
    for (const wrong of [undefined, null, '', ' ', '@', 5, '@two@names', `@${'x'.repeat(64)}`, '@a\nb']) {
        const result = await register('NoName', wrong);
        assert.equal(result.status, 400, JSON.stringify(wrong));
        assert.match(result.body.error, /ESO account name/);
    }
    assert.equal((await register('WithAt', '@some.name-1')).body.user.eso_handle, '@some.name-1');
    assert.equal((await register('NoAt', ' Console Name ')).body.user.eso_handle, '@Console Name');
    // Nobody can prove a name is theirs, so nobody can keep others from using it.
    assert.equal((await register('SameName', '@some.name-1')).status, 200);
});

test('nothing is added until the person says the ESO account is theirs', async t => {
    const { sql, person } = await fixture(t);
    const ann = await person('Ann');
    assert.equal((await ann.roster([character(ANN, 'Ann'), character(BEA, 'Bea', { level: 3 })])).body.status, 'waiting');
    assert.deepEqual(await ann.names(), []);
    const early = await ann.gear(ANN, 'Hat');
    assert.deepEqual([early.status, early.body.code], [409, 'ACCOUNT_NOT_CONNECTED']);

    const { accounts: [account], eso_handle } = await ann.accounts();
    assert.equal(eso_handle, '@Ann');
    assert.deepEqual([account.account_name, account.server, account.status, account.characters], ['@ann.test', 'NA', 'waiting', ['Ann', 'Bea']]);
    const stranger = await person('Stranger');
    assert.deepEqual((await stranger.accounts()).accounts, []);
    for (const action of ['connect', 'ignore']) assert.equal((await stranger.call('POST', `/api/game-accounts/${account.id}/${action}`)).status, 404);

    assert.equal((await ann.call('POST', `/api/game-accounts/${account.id}/connect`)).status, 200);
    assert.deepEqual(await ann.names(), ['Ann', 'Bea']);
    assert.equal((await ann.accounts()).eso_handle, '@ann.test');
    assert.equal((await ann.gear(ANN, 'Hat')).status, 200);
    assert.deepEqual(await sql('SELECT native_id, level FROM characters ORDER BY native_id'), [{ native_id: ANN, level: 50 }, { native_id: BEA, level: 3 }]);

    // The same ESO account on another website account is separate, and shows nothing of the first.
    await stranger.roster([character(ANN, 'Ann')]);
    const [copy] = (await stranger.accounts()).accounts;
    await stranger.call('POST', `/api/game-accounts/${copy.id}/connect`);
    const [theirs] = (await stranger.call('GET', '/api/characters')).body.characters;
    assert.deepEqual((await stranger.call('GET', `/api/characters/${theirs.id}/profile`)).body.gear, {});
});

test('renames, servers and old lists are told apart by ID', async t => {
    const { sql, person } = await fixture(t);
    const ann = await person('Ann');
    for (const server of ['NA', 'EU']) await ann.roster([character(ANN, 'Same Name')], { server });
    for (const { id } of (await ann.accounts()).accounts) await ann.call('POST', `/api/game-accounts/${id}/connect`);
    assert.deepEqual(await ann.names(), ['Same Name', 'Same Name']);
    const [{ id }] = await sql("SELECT c.id FROM characters c JOIN game_accounts a ON a.id = c.game_account_id WHERE a.server = 'NA'");

    // Repeating it changes nothing, a newer list renames, and a late older one doesn't undo that.
    await ann.roster([character(ANN, 'Same Name')]);
    await ann.roster([character(ANN, 'New Name'), character(BEA, 'Bea')], { captured_at: TIME + 10 });
    await ann.roster([character(ANN, 'Same Name')], { captured_at: TIME + 5 });
    assert.deepEqual(await ann.names(), ['Bea', 'New Name', 'Same Name']);
    assert.deepEqual(await sql('SELECT name FROM characters WHERE id = ?', [id]), [{ name: 'New Name' }]);
    // A character that is missing from a list stays.
    await ann.roster([character(BEA, 'Bea')], { captured_at: TIME + 20 });
    assert.deepEqual(await ann.names(), ['Bea', 'New Name', 'Same Name']);
    // A clock far in the future doesn't block the lists after it.
    await ann.roster([character(BEA, 'Future')], { captured_at: TIME * 2 });
    const now = Math.floor(Date.now() / 1000) + 1;
    await ann.roster([character(BEA, 'Present')], { captured_at: now });
    assert.ok((await ann.names()).includes('Present'));
});

test('characters that were already here are kept and joined, with their gear', async t => {
    const { sql, person } = await fixture(t);
    const ann = await person('Ann');
    const old = (await ann.upload('gear', { character_name: 'Ann', gear: [{ slot_id: 0, item_name: 'Old Hat' }] })).body.character_id;
    await ann.upload('gear', { character_name: 'Made Up', gear: [] });
    await ann.roster([character(ANN, 'Ann'), character(BEA, 'Bea')]);
    const { accounts: [account] } = await ann.accounts();
    assert.deepEqual(account.existing, ['Ann']);
    await ann.call('POST', `/api/game-accounts/${account.id}/connect`);
    assert.deepEqual(await ann.names(), ['Ann', 'Bea', 'Made Up']);
    assert.deepEqual(await sql('SELECT id FROM characters WHERE native_id = ?', [ANN]), [{ id: old }]);
    assert.equal((await ann.call('GET', `/api/characters/${old}/profile`)).body.gear[0].item_name, 'Old Hat');
    // An addon from before 1.8.0 still finds the same character.
    assert.equal((await ann.upload('gear', { character_name: 'Ann', gear: [] })).body.character_id, old);
});

test('a removed character stays away until it is put back, and disconnecting removes them all', async t => {
    const { sandbox, sql, person } = await fixture(t);
    const ann = await person('Ann');
    await ann.roster([character(ANN, 'Ann'), character(BEA, 'Bea')]);
    const [{ id: account }] = (await ann.accounts()).accounts;
    await ann.call('POST', `/api/game-accounts/${account}/connect`);
    const { character_id } = (await ann.gear(ANN, 'Hat')).body;
    assert.equal((await ann.call('DELETE', `/api/characters/${character_id}`)).status, 200);
    assert.deepEqual(await sql('SELECT * FROM character_gear'), []);
    await ann.roster([character(ANN, 'Ann'), character(BEA, 'Bea')], { captured_at: TIME + 1 });
    assert.equal((await ann.gear(ANN, 'Hat')).status, 200, 'accepted, so it does not wait forever');
    assert.deepEqual([await ann.names(), await sql('SELECT * FROM character_gear')], [['Bea'], []]);
    assert.deepEqual((await ann.accounts()).removed, [{ id: character_id, name: 'Ann' }]);
    const other = await person('Other');
    assert.equal((await other.call('POST', `/api/characters/${character_id}/restore`)).status, 404);
    await ann.call('POST', `/api/characters/${character_id}/restore`);
    await ann.gear(ANN, 'Hat');
    assert.deepEqual(await ann.names(), ['Ann', 'Bea']);

    await ann.call('POST', `/api/game-accounts/${account}/ignore`);
    assert.deepEqual([await ann.names(), await sql('SELECT * FROM character_gear')], [[], []]);
    assert.equal((await ann.roster([character(ANN, 'Ann')], { captured_at: TIME + 2 })).body.status, 'ignored');
    assert.equal((await ann.gear(ANN, 'Hat')).status, 409);
    await ann.call('POST', `/api/game-accounts/${account}/connect`);
    assert.deepEqual(await ann.names(), ['Ann']);

    await query(sandbox.dbPath, 'UPDATE users SET password_hash = ? WHERE id = ?', [require('../password_helpers').hashPassword('first password'), ann.id]);
    const { data } = (await ann.call('POST', '/api/auth/export', { password: 'first password' })).body;
    assert.deepEqual(data.game_accounts.map(saved => [saved.account_name, saved.characters[0].id]), [['@ann.test', ANN]]);
});

test('a list that is wrong anywhere changes nothing', async t => {
    const { sql, person } = await fixture(t);
    const ann = await person('Ann');
    const good = character(ANN, 'Ann');
    for (const [characters, changes] of [
        [[]], ['x'], [[null]], [[good, good]], [Array.from({ length: 51 }, (_, index) => character(String(index + 1), 'X'))],
        [[{ ...good, id: Number(ANN) }]], [[{ ...good, id: '0' }]], [[{ ...good, name: '' }]], [[good, character(BEA, 'Bea', { class: 'Bard' })]], [[{ ...good, level: 51 }]],
        [[good], { server: 'PTS' }], [[good], { account: '' }], [[good], { captured_at: 'now' }],
    ]) assert.equal((await ann.roster(characters, changes)).status, 400, JSON.stringify([characters, changes]).slice(0, 90));
    assert.deepEqual(await sql('SELECT * FROM game_accounts'), []);
    assert.equal((await ann.gear(5, 'Hat')).status, 400);
});
