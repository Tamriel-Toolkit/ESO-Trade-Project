// Numbered schema changes. Each runs once, in order, and is recorded in _schema_migrations.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sqlite3 = require('sqlite3');
const { statements, withTransaction } = require('./sqlite_writer');

// Released files never change. To alter the schema, add migrations/NNNN_name.sql and a line here.
const MIGRATIONS = [
    {
        version: 1,
        name: 'baseline',
        files: ['migrations/0001_core.sql', 'listing_lifecycle.sql', 'market_offers.sql', 'price_history.sql'],
    },
    { version: 2, name: 'account_links', files: ['migrations/0002_account_links.sql'] },
    { version: 3, name: 'moderation', files: ['migrations/0003_moderation.sql'] },
    { version: 4, name: 'game_accounts', files: ['migrations/0004_game_accounts.sql'] },
];

const LEDGER = `CREATE TABLE IF NOT EXISTS _schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    app_revision TEXT NOT NULL,
    duration_ms INTEGER NOT NULL
)`;
// Long enough for another process to finish upgrading a large database first.
const OWNERSHIP_WAIT_MS = 60000;

function load(migrations, directory) {
    return migrations.map((migration, index) => {
        if (migration.version !== index + 1) throw new Error('Migrations must be numbered 1, 2, 3 without gaps.');
        // Git may check files out with either kind of line ending.
        const sql = migration.files
            .map(file => fs.readFileSync(path.join(directory, file), 'utf8').replace(/\r\n/g, '\n')).join('\n');
        return { ...migration, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

const quoted = name => `"${name.replace(/"/g, '""')}"`;
const normalized = sql => sql.replace(/\s+/g, ' ').replace(/ ?([(),]) ?/g, '$1').trim();

async function describe(all) {
    const objects = new Map();
    for (const { type, name, sql } of await all("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")) {
        const object = { type, name, sql: normalized(sql || '') };
        if (type === 'table') {
            object.columns = await all(`PRAGMA table_info(${quoted(name)})`);
            const primary = object.columns.filter(column => column.pk).map(column => column.name);
            object.unique = new Set(primary.length ? [primary.sort().join(', ')] : []);
            for (const index of await all(`PRAGMA index_list(${quoted(name)})`)) {
                if (!index.unique || index.partial) continue;
                const columns = await all(`PRAGMA index_info(${quoted(index.name)})`);
                object.unique.add(columns.map(column => column.name).sort().join(', '));
            }
        }
        objects.set(name, object);
    }
    return objects;
}

// What a new database looks like after these migrations.
async function expectedSchema(migrations) {
    const memory = new sqlite3.Database(':memory:');
    try {
        const { exec, all } = statements(memory);
        for (const migration of migrations) await exec(migration.sql);
        return await describe(all);
    } finally {
        await new Promise(resolve => memory.close(resolve));
    }
}

// Older table definitions are accepted when every column and unique key the app relies on is there.
function schemaProblems(expected, actual) {
    const problems = [];
    for (const [name, wanted] of expected) {
        const found = actual.get(name);
        if (!found || found.type !== wanted.type) {
            problems.push(`missing ${wanted.type} ${name}`);
        } else if (wanted.type !== 'table') {
            if (found.sql !== wanted.sql) problems.push(`${wanted.type} ${name} has a different definition`);
        } else {
            const columns = new Set(found.columns.map(column => column.name));
            for (const column of wanted.columns) {
                if (!columns.has(column.name)) problems.push(`missing column ${name}.${column.name}`);
            }
            for (const key of wanted.unique) {
                if (!found.unique.has(key)) problems.push(`missing unique key ${name}(${key})`);
            }
        }
    }
    return problems;
}

// Prepare a database that is older than the ledger: add columns it lacks, and drop outdated
// indexes, views and triggers so the baseline creates the current ones. No rows are touched.
async function adopt(expected, actual, exec) {
    for (const [name, wanted] of expected) {
        const found = actual.get(name);
        if (!found) continue;
        if (wanted.type !== 'table') {
            if (found.type === wanted.type && found.sql !== wanted.sql) await exec(`DROP ${wanted.type} ${quoted(name)}`);
            continue;
        }
        const columns = new Set((found.columns || []).map(column => column.name));
        for (const column of wanted.columns) {
            if (columns.has(column.name)) continue;
            await exec(`ALTER TABLE ${quoted(name)} ADD COLUMN ${quoted(column.name)} ${column.type}`
                + (column.notnull ? ' NOT NULL' : '')
                + (column.dflt_value === null ? ''
                    : column.dflt_value.includes('(') ? ` DEFAULT (${column.dflt_value})` : ` DEFAULT ${column.dflt_value}`));
        }
    }
}

function checkLedger(ledger, migrations) {
    ledger.forEach((row, index) => {
        const known = migrations.find(migration => migration.version === row.version);
        if (!known) {
            throw new Error(`This database is at schema version ${row.version}, but this app only knows up to `
                + `${migrations.length}. Update the app, or restore the backup made before that upgrade.`);
        }
        if (row.version !== index + 1) throw new Error(`Schema version ${index + 1} is missing from the migration record.`);
        if (row.checksum !== known.checksum) {
            throw new Error(`Migration ${row.version} (${known.name}) was edited after this database applied it. `
                + 'Restore the original file and put the change in a new migration.');
        }
    });
}

// Copy the database as it was before this upgrade. The caller holds the write lock, so nothing can change meanwhile.
async function backUp(dbPath, target) {
    fs.rmSync(target, { force: true });
    const reader = new sqlite3.Database(dbPath);
    try {
        await statements(reader).run('VACUUM INTO ?', [target]);
    } finally {
        await new Promise(resolve => reader.close(resolve));
    }
}

/** Bring the database up to date, or leave it exactly as it was and throw. */
async function migrate(dbPath, { migrations = MIGRATIONS, directory = __dirname, logger = console } = {}) {
    const known = load(migrations, directory);
    const revision = process.env.APP_REVISION || require('./package.json').version;
    const partial = `${dbPath}.before-upgrade.partial.db`;
    let backup = null;
    let result;
    try {
        result = await withTransaction(dbPath, async (run, get, all, exec) => {
            const before = await describe(all);
            const ledger = before.has('_schema_migrations')
                ? await all('SELECT version, checksum FROM _schema_migrations ORDER BY version') : [];
            checkLedger(ledger, known);
            const loose = (await all('PRAGMA foreign_key_check')).length;
            const pending = known.slice(ledger.length);

            if (pending.length && before.size) {
                await backUp(dbPath, partial);
                backup = `${dbPath}.before-v${known.length}-${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}.db`;
            }
            await exec(LEDGER);
            for (const migration of pending) {
                const started = Date.now();
                try {
                    if (migration.version === 1) await adopt(await expectedSchema(known.slice(0, 1)), before, exec);
                    await exec(migration.sql);
                } catch (error) {
                    throw new Error(`Migration ${migration.version} (${migration.name}) failed: ${error.message}`, { cause: error });
                }
                await run('INSERT INTO _schema_migrations VALUES (?, ?, ?, ?, ?, ?)', [
                    migration.version, migration.name, migration.checksum, new Date().toISOString(), revision, Date.now() - started]);
            }

            const problems = schemaProblems(await expectedSchema(known), await describe(all));
            if (problems.length) throw new Error(`The database does not match schema version ${known.length}: ${problems.join('; ')}.`);
            if ((await all('PRAGMA foreign_key_check')).length > loose) throw new Error('The upgrade would have left rows without the record they belong to.');
            return { version: known.length, applied: pending.map(migration => migration.version) };
        }, { waitMs: OWNERSHIP_WAIT_MS, foreignKeys: false });
    } catch (error) {
        // Nothing was committed, so the copy is no use.
        if (backup) fs.rmSync(partial, { force: true });
        throw error;
    }
    if (backup) {
        fs.renameSync(partial, backup);
        logger.log(`[DATABASE] Copy from before the upgrade: ${backup}`);
    }
    logger.log(`[DATABASE] Schema version ${result.version}${result.applied.length ? ` (applied ${result.applied.join(', ')})` : ''}.`);
    return { ...result, backup };
}

module.exports = { MIGRATIONS, migrate };
