// Times the build and request lists on generated data in a temporary folder.
// Usage: node benchmarks/browse_lists.js [builds] [requests]
const sqlite3 = require('sqlite3');
const { createSandbox } = require('../test-support/sandbox');

const BUILDS = Number(process.argv[2]) || 10000;
const REQUESTS = Number(process.argv[3]) || 100000;
const RUNS = 5;

const numbers = count => `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ${count})`;
const SEED = [
    `${numbers(BUILDS)} INSERT INTO builds (user_id, title, description, class, role, author, is_curated, created_at)
     SELECT 1, 'Bench build ' || x, 'Bench notes', CASE x % 3 WHEN 0 THEN 'Templar' WHEN 1 THEN 'Warden' ELSE 'All' END,
        CASE x % 2 WHEN 0 THEN 'Tank' ELSE 'Healer' END, '@Bench' || (x % 50), 0, datetime('now', '-' || (x % 500) || ' hours') FROM n`,
    `${numbers(12)} INSERT INTO build_items (build_id, slot_id, slot_name, item_name, set_name, is_tradeable)
     SELECT b.id, x, 'Slot', 'Bench item', 'Bench''s Set ' || ((b.id + x) % 300), x % 2 FROM builds b, n WHERE b.is_curated = 0`,
    `${numbers(REQUESTS)} INSERT INTO trade_requests (user_id, request_type, server, buyer_display_handle, game_item_id, item_name, set_name, category,
        quantity, quality, offered_gold_price, status, created_at, expires_at)
     SELECT 1, CASE x % 2 WHEN 0 THEN 'WTB' ELSE 'CRAFTING' END, CASE x % 4 WHEN 0 THEN 'EU' ELSE 'NA' END, '@Bench', x % 5000 + 1,
        'Bench item ' || (x % 5000), 'Bench''s Set ' || (x % 300), 'Apparel', x % 20 + 1, x % 5 + 1, x % 9000 + 1,
        CASE WHEN x % 10 < 6 THEN 'OPEN' WHEN x % 10 < 8 THEN 'IN_PROGRESS' ELSE 'FULFILLED' END,
        datetime('now', '-' || (x % 9000) || ' minutes'), datetime('now', '+7 days') FROM n`,
];
const LISTS = {
    'builds, no filters': '/api/builds?limit=25&sort=newest',
    'builds, set search': '/api/builds?limit=25&sort=newest&search=benchs%20set%20299',
    'builds, no match': '/api/builds?limit=25&sort=newest&search=zzzz',
    'builds, last page': `/api/builds?limit=25&sort=newest&offset=${BUILDS - 25}`,
    'requests, open': '/api/requests?limit=25&server=NA&status=OPEN&sort=newest',
    'requests, all': '/api/requests?limit=25&server=NA&status=ALL&sort=gold_desc',
    'requests, search': '/api/requests?limit=25&server=NA&status=OPEN&search=benchs%20299',
    'requests, last page': `/api/requests?limit=25&server=NA&status=OPEN&offset=${Math.floor(REQUESTS * 0.45) - 100}`,
};

(async () => {
    const sandbox = createSandbox();
    try {
        await sandbox.start();
        await sandbox.stop();
        const db = new sqlite3.Database(sandbox.dbPath);
        for (const sql of SEED) await new Promise((resolve, reject) => db.run(sql, error => (error ? reject(error) : resolve())));
        await new Promise(resolve => db.close(resolve));
        const base = `http://127.0.0.1:${await sandbox.start()}`;
        console.log(`${BUILDS.toLocaleString()} builds, ${REQUESTS.toLocaleString()} requests`);
        for (const [name, path] of Object.entries(LISTS)) {
            const times = [];
            let total, bytes;
            for (let run = 0; run < RUNS; run++) {
                const started = performance.now();
                const response = await fetch(base + path);
                const text = await response.text();
                times.push(performance.now() - started);
                if (!response.ok) throw new Error(`${name}: ${response.status} ${text}`);
                ({ total } = JSON.parse(text));
                bytes = text.length;
            }
            times.sort((a, b) => a - b);
            console.log(`${name.padEnd(20)} median ${times[2].toFixed(0).padStart(5)} ms, slowest ${times[4].toFixed(0).padStart(5)} ms, ${total} results, ${(bytes / 1024).toFixed(0)} KB`);
        }
    } finally {
        await sandbox.dispose();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
