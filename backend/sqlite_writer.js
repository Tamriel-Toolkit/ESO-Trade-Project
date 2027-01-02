const sqlite3 = require('sqlite3');
const { rollbackTransaction } = require('./database_helpers');
const metrics = require('./observability/metrics');

const WAIT_MS = 5000;
const MAX_WAITERS = 32;

function busyError() {
    metrics.count('database_busy_total');
    return Object.assign(new Error('The site is busy. Try again in a few seconds.'), { status: 503 });
}

// One active writer per API process. Waiters hold neither SQLite connections nor worker threads.
// The operation receives what is left of waitMs, so queueing and then waiting on
// SQLite's own lock share one limit instead of adding up.
function createWriterQueue(maxWaiters = MAX_WAITERS, waitMs = WAIT_MS) {
    const waiting = [];
    let active = false;
    return async function admit(operation) {
        const asked = Date.now();
        const deadline = asked + waitMs;
        if (active) {
            if (waiting.length >= maxWaiters) throw busyError();
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    waiting.splice(waiting.indexOf(wake), 1);
                    reject(busyError());
                }, waitMs);
                function wake() {
                    clearTimeout(timer);
                    resolve();
                }
                waiting.push(wake);
            });
        }
        active = true;
        const started = Date.now();
        metrics.time('database_write_wait_seconds', started - asked);
        try {
            return await operation(Math.max(1, deadline - Date.now()));
        } finally {
            metrics.time('database_write_seconds', Date.now() - started);
            if (waiting.length) waiting.shift()();
            else active = false;
        }
    };
}

const admitWriter = createWriterQueue();

function statements(db) {
    const run = (sql, params = []) => new Promise((resolve, reject) => {
        db.run(sql, params, function (error) {
            if (error) reject(error);
            else resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
    const query = method => (sql, params = []) => new Promise((resolve, reject) => {
        db[method](sql, params, (err, result) => err ? reject(err) : resolve(result));
    });
    // Runs a whole SQL file. SQLite finds the statement ends, so triggers are safe.
    const exec = sql => new Promise((resolve, reject) => db.exec(sql, error => error ? reject(error) : resolve()));
    return { run, get: query('get'), all: query('all'), exec };
}

async function configureConnection(connection, waitMs = WAIT_MS) {
    const { run, get } = statements(connection);
    connection.configure('busyTimeout', waitMs);
    for (const [name, value] of Object.entries({
        journal_mode: 'wal', foreign_keys: 1, synchronous: 2,
        busy_timeout: waitMs, cache_size: -2048, temp_store: 1
    })) {
        await run(`PRAGMA ${name} = ${value}`);
        const row = await get(`PRAGMA ${name}`);
        if (Object.values(row)[0] !== value) throw new Error(`SQLite refused required ${name}=${value}`);
    }
}

// options.waitMs replaces the usual limit on waiting for another process to finish writing.
// options.foreignKeys: false is only for upgrades, where replacing a table must not delete the rows that point to it.
function withTransaction(dbPath, operation, options = {}) {
    return admitWriter(async remainingMs => {
        const waitMs = options.waitMs || remainingMs;
        const connection = await new Promise((resolve, reject) => {
            const opened = new sqlite3.Database(dbPath, sqlite3.OPEN_READWRITE, err => err ? reject(err) : resolve(opened));
        });
        const { run, get, all, exec } = statements(connection);
        let began = false;
        try {
            await configureConnection(connection, waitMs);
            if (options.foreignKeys === false) await run('PRAGMA foreign_keys = 0');
            await run('BEGIN IMMEDIATE');
            began = true;
            const result = await operation(run, get, all, exec);
            await run('COMMIT');
            return result;
        } catch (error) {
            if (began) await rollbackTransaction(run, 'Owned SQLite transaction', error);
            else if (error.code === 'SQLITE_BUSY' || error.code === 'SQLITE_LOCKED') throw busyError();
            throw error;
        } finally {
            // Never pool or replay this connection, even if COMMIT or ROLLBACK failed.
            await new Promise((resolve, reject) => connection.close(err => err ? reject(err) : resolve()));
        }
    });
}

module.exports = { configureConnection, statements, createWriterQueue, withTransaction };
