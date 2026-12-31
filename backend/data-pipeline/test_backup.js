const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { installSnapshot, takeSnapshot, verifySnapshot } = require('../backup/snapshot');
const { MIGRATIONS, migrate } = require('../migrations');
const { withTransaction } = require('../sqlite_writer');
const { createSandbox, query } = require('../test-support/sandbox');

async function setup(t) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    fs.writeFileSync(sandbox.dbPath, '');
    await migrate(sandbox.dbPath, { logger: { log() {} } });
    const addUser = name => withTransaction(sandbox.dbPath, run =>
        run("INSERT INTO users (username, email, password_hash) VALUES (?, ? || '@example.test', 'x')", [name, name]));
    const users = async file => (await query(file || sandbox.dbPath, 'SELECT username FROM users ORDER BY id')).map(row => row.username);
    return { sandbox, dbPath: sandbox.dbPath, directory: path.join(sandbox.root, 'snapshot'), addUser, users };
}

test('a snapshot is complete while the site keeps writing', async t => {
    const { dbPath, directory, addUser, users } = await setup(t);
    await addUser('first');
    let writing = true;
    let written = 0;
    const writer = (async () => { while (writing) await addUser(`busy${written++}`); })();
    const manifests = [];
    for (let round = 0; round < 3; round++) manifests.push(await takeSnapshot(dbPath, directory));
    writing = false;
    await writer;
    const manifest = await verifySnapshot(directory);
    assert.deepEqual(manifest, manifests[2]);
    assert.equal(manifest.schema_version, MIGRATIONS.length);
    assert.equal(manifest.broken_references, 0);
    const copied = await users(path.join(directory, 'eso_catalog.db'));
    assert.equal(copied.length, manifest.counts.users);
    assert.deepEqual(copied, (await users()).slice(0, copied.length));
    assert.deepEqual(fs.readdirSync(directory).sort(), ['eso_catalog.db', 'manifest.json']);
});

test('a damaged database is not backed up over a good copy', async t => {
    const { dbPath, directory, addUser } = await setup(t);
    await addUser('kept');
    const good = await takeSnapshot(dbPath, directory);
    await query(dbPath, 'PRAGMA wal_checkpoint(TRUNCATE)');
    const file = fs.openSync(dbPath, 'r+');
    fs.writeSync(file, Buffer.alloc(4096 * 6, 0x5a), 0, 4096 * 6, 4096 * 2);
    fs.closeSync(file);
    await assert.rejects(takeSnapshot(dbPath, directory), /malformed|damaged/);
    assert.deepEqual(await verifySnapshot(directory), good);
});

test('restoring moves the old database aside with its -wal and -shm files', async t => {
    const { dbPath, directory, addUser, users } = await setup(t);
    await addUser('before');
    await takeSnapshot(dbPath, directory);
    await addUser('after');
    for (const suffix of ['-wal', '-shm']) fs.writeFileSync(dbPath + suffix, 'left over');
    const { replaced } = await installSnapshot(directory, dbPath);
    assert.deepEqual(fs.readdirSync(replaced).sort(), ['eso_catalog.db', 'eso_catalog.db-shm', 'eso_catalog.db-wal']);
    assert.deepEqual(await users(), ['before']);
    assert.deepEqual((await migrate(dbPath, { logger: { log() {} } })).applied, []);
});

test('a changed or incomplete copy is refused and the database stays', async t => {
    const { dbPath, directory, addUser, users } = await setup(t);
    await addUser('current');
    await takeSnapshot(dbPath, directory);
    const copy = path.join(directory, 'eso_catalog.db');
    fs.appendFileSync(copy, 'x');
    await assert.rejects(installSnapshot(directory, dbPath), /does not match its manifest/);
    fs.rmSync(path.join(directory, 'manifest.json'));
    await assert.rejects(installSnapshot(directory, dbPath), /manifest\.json/);
    assert.deepEqual(await users(), ['current']);
});
