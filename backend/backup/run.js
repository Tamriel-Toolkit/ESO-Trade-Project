// Backs up the database to encrypted off-server storage with restic.
//   node backup/run.js            every hour, for the backup service
//   node backup/run.js once       one backup now
//   node backup/run.js status     fails if the last good backup is too old
//   node backup/run.js restore [snapshot]   replace the database; stop the API first
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { installSnapshot, takeSnapshot } = require('./snapshot');

const HOUR = 3600 * 1000;
const STALE_AFTER = 2 * HOUR;
const TAG = 'eso-marketplace';
const dbPath = process.env.DB_PATH;
const work = process.env.BACKUP_DIR;
const lastGood = () => path.join(work, 'last-good');
const log = message => console.log(`${new Date().toISOString()} [BACKUP] ${message}`);

function restic(...args) {
    return new Promise((resolve, reject) => {
        // Restic's own messages never include the password or storage keys.
        const child = spawn('restic', ['--retry-lock', '5m', ...args], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 45 * 60 * 1000 });
        child.once('error', reject);
        child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`restic ${args[0]} failed (${signal || code}).`)));
    });
}

// A service such as healthchecks.io expects this every hour and alerts when it stops, even if the whole server is down.
async function ping(suffix = '') {
    const url = process.env.BACKUP_PING_URL;
    if (!url) return;
    try {
        await fetch(url.replace(/\/$/, '') + suffix, { method: 'POST', signal: AbortSignal.timeout(10000) });
    } catch {
        log('The alert service could not be reached.');
    }
}

async function backUp() {
    const started = Date.now();
    const manifest = await takeSnapshot(dbPath, path.join(work, 'snapshot'));
    if (manifest.broken_references) log(`Warning: ${manifest.broken_references} rows refer to something that no longer exists.`);
    // Only removes locks left by a backup that was killed.
    await restic('unlock');
    await restic('backup', '--tag', TAG, '--host', TAG, path.join(work, 'snapshot'));
    fs.writeFileSync(lastGood(), manifest.created_at, { flush: true });
    log(`Saved ${Math.round(manifest.bytes / 1e6)} MB, schema version ${manifest.schema_version}, in ${Math.round((Date.now() - started) / 1000)} seconds.`);
}

// Only after a good backup. The newest is always kept, however old it is.
async function tidy() {
    await restic('forget', '--tag', TAG, '--host', TAG, '--group-by', 'host,tags', '--keep-last', '1',
        '--keep-hourly', '24', '--keep-daily', '7', '--keep-weekly', '4', '--prune');
    await restic('check');
}

let lastTidy = 0;
async function attempt() {
    try {
        await backUp();
        await ping();
    } catch (error) {
        log(`Failed: ${error.message}`);
        await ping('/fail');
        return false;
    }
    if (Date.now() - lastTidy > 24 * HOUR) {
        try {
            await tidy();
            lastTidy = Date.now();
        } catch (error) {
            log(`The new backup is saved, but removing old ones or checking the storage failed: ${error.message}`);
            await ping('/fail');
        }
    }
    return true;
}

async function forever() {
    process.once('SIGTERM', () => process.exit(0));
    for (;;) {
        const next = Date.now() + HOUR;
        const saved = await attempt();
        // Try again sooner after a failure. Runs never overlap.
        await new Promise(resolve => setTimeout(resolve, saved ? Math.max(0, next - Date.now()) : HOUR / 6));
    }
}

function status() {
    const saved = fs.existsSync(lastGood()) ? Date.parse(fs.readFileSync(lastGood(), 'utf8')) : 0;
    if (Date.now() - saved > STALE_AFTER) {
        throw new Error(saved ? `The last good backup is from ${new Date(saved).toISOString()}.` : 'There is no good backup yet.');
    }
}

async function apiIsRunning() {
    try {
        await fetch(process.env.API_URL, { signal: AbortSignal.timeout(3000) });
        return true;
    } catch {
        return false;
    }
}

async function restore(id = 'latest') {
    if (process.env.API_URL && await apiIsRunning()) throw new Error('Stop the API before restoring.');
    const target = path.join(work, 'restore');
    fs.rmSync(target, { recursive: true, force: true });
    try {
        await restic('restore', id, '--tag', TAG, '--host', TAG, '--target', target);
        // Restic recreates the full path the snapshot had.
        const { manifest, replaced } = await installSnapshot(path.join(target, path.join(work, 'snapshot')), dbPath);
        log(`Restored the database from ${manifest.created_at}: ${JSON.stringify(manifest.counts)}`);
        if (replaced) log(`The previous database was moved to ${replaced}.`);
    } finally {
        fs.rmSync(target, { recursive: true, force: true });
    }
}

const commands = { undefined: forever, once: async () => { if (!await attempt()) process.exitCode = 1; }, status, restore };

async function main() {
    const [command, argument] = process.argv.slice(2);
    if (!Object.hasOwn(commands, String(command))) throw new Error(`Unknown command ${command}. Use once, status or restore.`);
    for (const name of ['DB_PATH', 'BACKUP_DIR']) if (!process.env[name]) throw new Error(`${name} is not set.`);
    fs.mkdirSync(work, { recursive: true, mode: 0o700 });
    await commands[command](argument);
}

main().catch(error => {
    log(error.message);
    process.exitCode = 1;
});
