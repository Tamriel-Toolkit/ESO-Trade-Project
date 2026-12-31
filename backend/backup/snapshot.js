// A checked copy of the live database, made while the site keeps running.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3');
const { statements } = require('../sqlite_writer');

const DATABASE = 'eso_catalog.db';
const MANIFEST = 'manifest.json';
const COUNTED = ['users', 'characters', 'trade_requests', 'saved_searches', 'native_listing_observations',
    'native_listing_tombstones', 'listing_price_history'];

async function withDatabase(file, mode, operation) {
    const db = await new Promise((resolve, reject) => {
        const opened = new sqlite3.Database(file, mode, error => error ? reject(error) : resolve(opened));
    });
    try {
        db.configure('busyTimeout', 5000);
        return await operation(statements(db));
    } finally {
        await new Promise(resolve => db.close(resolve));
    }
}

async function sha256(file) {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
}

function sync(target) {
    const handle = fs.openSync(target, 'r+');
    try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
}

// Reads every page. Throws if the file is damaged or is not this app's database.
async function inspect(file) {
    return withDatabase(file, sqlite3.OPEN_READONLY, async ({ get, all }) => {
        const problems = (await all('PRAGMA integrity_check(5)')).map(row => row.integrity_check);
        if (problems.join() !== 'ok') throw new Error(`The database is damaged: ${problems.join('; ')}`);
        const { version } = await get('SELECT MAX(version) AS version FROM _schema_migrations');
        const counts = {};
        for (const table of COUNTED) counts[table] = (await get(`SELECT COUNT(*) AS count FROM ${table}`)).count;
        return { schema_version: version, broken_references: (await all('PRAGMA foreign_key_check')).length, counts };
    });
}

/** Replace the files in directory with a new snapshot. On failure the previous one stays. */
async function takeSnapshot(dbPath, directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const next = path.join(directory, `${DATABASE}.next`);
    fs.rmSync(next, { force: true });
    const needed = fs.statSync(dbPath).size * 1.2;
    const { bavail, bsize } = fs.statfsSync(directory);
    if (bavail * bsize < needed) throw new Error(`Not enough disk space: ${Math.ceil(needed / 1e6)} MB needed, ${Math.floor(bavail * bsize / 1e6)} MB free.`);
    try {
        await withDatabase(dbPath, sqlite3.OPEN_READWRITE, ({ run }) => run('VACUUM INTO ?', [next]));
        const manifest = {
            created_at: new Date().toISOString(),
            app_revision: process.env.APP_REVISION || null,
            bytes: fs.statSync(next).size,
            sha256: await sha256(next),
            ...await inspect(next),
        };
        sync(next);
        // Without a manifest a half-replaced snapshot can't be mistaken for a complete one.
        fs.rmSync(path.join(directory, MANIFEST), { force: true });
        fs.renameSync(next, path.join(directory, DATABASE));
        fs.writeFileSync(path.join(directory, MANIFEST), JSON.stringify(manifest, null, 2), { flush: true });
        return manifest;
    } finally {
        fs.rmSync(next, { force: true });
    }
}

/** Check that a snapshot is complete and undamaged. */
async function verifySnapshot(directory) {
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, MANIFEST), 'utf8'));
    const file = path.join(directory, DATABASE);
    if (await sha256(file) !== manifest.sha256) throw new Error('The database copy does not match its manifest.');
    const found = await inspect(file);
    if (found.schema_version !== manifest.schema_version || JSON.stringify(found.counts) !== JSON.stringify(manifest.counts)) {
        throw new Error('The database copy does not hold what its manifest lists.');
    }
    return manifest;
}

/** Put a verified snapshot in place. The old database and its -wal and -shm files are moved aside together. */
async function installSnapshot(directory, dbPath) {
    const manifest = await verifySnapshot(directory);
    const next = `${dbPath}.restoring`;
    fs.rmSync(next, { force: true });
    fs.copyFileSync(path.join(directory, DATABASE), next);
    sync(next);
    if (await sha256(next) !== manifest.sha256) throw new Error('Copying the database failed.');
    let replaced = null;
    const old = ['', '-wal', '-shm', '-journal'].filter(suffix => fs.existsSync(dbPath + suffix));
    if (old.length) {
        replaced = path.join(path.dirname(dbPath), `replaced-${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`);
        fs.mkdirSync(replaced);
        for (const suffix of old) fs.renameSync(dbPath + suffix, path.join(replaced, path.basename(dbPath) + suffix));
    }
    fs.renameSync(next, dbPath);
    return { manifest, replaced };
}

module.exports = { DATABASE, MANIFEST, installSnapshot, takeSnapshot, verifySnapshot };
