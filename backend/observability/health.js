const fs = require('node:fs');
const path = require('node:path');
const { withTransaction } = require('../sqlite_writer');
const { heartbeat } = require('./heartbeat');
const metrics = require('./metrics');

const REUSE_MS = 5000;
const LIMIT_MS = 6000;
const HEARTBEAT_MS = 60 * 1000;

function createHealth({ dbPath, iconDirectory, minimumFreeMb = 200 }) {
    let stopping = false;
    let started = false;
    let last = null;
    let running = null;

    const checks = {
        // Takes the write lock, so a read-only or damaged database fails. A queue of other writers is not a fault.
        async database() {
            // With a read-only file, writes still reach the -wal file and are stuck there.
            await fs.promises.access(dbPath, fs.constants.W_OK);
            try {
                await withTransaction(dbPath, (_run, get) => get('SELECT version FROM _schema_migrations LIMIT 1'));
            } catch (error) {
                if (error.status !== 503) throw error;
            }
        },
        async disk() {
            const { bavail, bsize } = await fs.promises.statfs(path.dirname(dbPath));
            const free = Math.floor(bavail * bsize / 1e6);
            if (free < minimumFreeMb) throw new Error(`Only ${free} MB of disk space left.`);
        },
        async icons() {
            await fs.promises.mkdir(iconDirectory, { recursive: true });
            const probe = path.join(iconDirectory, `.probe-${process.pid}`);
            await fs.promises.writeFile(probe, '');
            await fs.promises.rm(probe);
        },
    };

    async function runChecks() {
        const problems = {};
        await Promise.all(Object.entries(checks).map(async ([name, check]) => {
            try { await check(); } catch (error) { problems[name] = error.message; }
        }));
        last = { at: Date.now(), problems };
        const names = Object.keys(problems);
        metrics.count('health_checks_total', { result: names.length ? 'failed' : 'ok' });
        if (names.length) console.error({ message: 'Health check failed', problems });
        return last;
    }

    // Never more than one set of checks at a time, even if one of them hangs.
    async function problems() {
        if (stopping) return { stopping: 'The API is shutting down.' };
        if (!started) return { starting: 'The API is still starting.' };
        if (last && Date.now() - last.at < REUSE_MS) return last.problems;
        running ||= runChecks().finally(() => { running = null; });
        let timer;
        const slow = new Promise(resolve => { timer = setTimeout(() => resolve({ problems: { slow: 'The checks took too long.' } }), LIMIT_MS); });
        const result = await Promise.race([running, slow]);
        clearTimeout(timer);
        return result.problems;
    }

    return {
        /** Outside /api, so the web server never passes these on to visitors. */
        routes(app) {
            app.get('/health/live', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));
            app.get('/health/ready', async (_req, res) => {
                const found = await problems();
                const ok = Object.keys(found).length === 0;
                res.status(ok ? 200 : 503).set('Cache-Control', 'no-store').json({ ok, problems: found });
            });
            app.get('/metrics', (_req, res) => res.type('text/plain').send(metrics.render()));
        },
        start(alertUrl) {
            started = true;
            metrics.gauge('process_memory_bytes', () => process.memoryUsage().rss);
            metrics.gauge('database_wal_bytes', () => fs.statSync(`${dbPath}-wal`, { throwIfNoEntry: false })?.size ?? 0);
            if (!alertUrl) return;
            const report = async () => heartbeat(alertUrl, Object.keys(await problems()).length === 0);
            report();
            setInterval(report, HEARTBEAT_MS).unref();
        },
        stop() { stopping = true; },
    };
}

module.exports = { createHealth };
