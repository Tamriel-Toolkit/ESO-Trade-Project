// Measures marketplace searches through the real API.
//   node benchmarks/market_search.js [listings]
// It builds test data in a temporary sandbox and never opens the real database.
const { createSandbox } = require('../test-support/sandbox');
const { statements } = require('../sqlite_writer');
const sqlite3 = require('sqlite3');

const LISTINGS = Number(process.argv[2] || 200000);
const ITEMS = 20000;
const RUNS = 5;

const FIRST = ["Mother's Sorrow", "Order's Wrath", 'Dreugh', 'Rubedite', 'Ancestor Silk', 'Deadly Strike', 'Perfect', 'Tide-Born'];
const SECOND = ['Wax', 'Ring', 'Cuirass', 'Inferno Staff', 'Necklace', 'Dagger', 'Robe', 'Ingot'];

const SEARCHES = {
    'no filters': '',
    'one word': 'search=ring',
    'two words': 'search=order%27s%20ring',
    'rare item': 'search=wax%20777',
    'best deals': 'sort=value_index',
    'lowest price': 'sort=price_asc',
    'deals only': 'min_value_index=1.25&sort=value_index',
    'trait filter': 'trait=Divines',
    'category': 'category=Weapons&rarity=4',
    'last page': `sort=price_asc&offset=${LISTINGS / 2 - 20}`,
};

async function fill(dbPath) {
    const db = new sqlite3.Database(dbPath);
    const { run } = statements(db);
    const pick = (list, by) => `CASE ${by} ${list.map((name, i) => `WHEN ${i} THEN '${name.replace(/'/g, "''")}'`).join(' ')} END`;
    await run('BEGIN');
    await run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${ITEMS})
        INSERT INTO items (game_item_id, name, category, subcategory, rarity, metadata)
        SELECT 1000000 + i, ${pick(FIRST, 'i % 8')} || ' ' || ${pick(SECOND, '(i / 8) % 8')} || ' ' || i,
            CASE i % 3 WHEN 0 THEN 'Weapons' WHEN 1 THEN 'Apparel' ELSE 'Materials' END, 'Test', 1 + i % 5,
            json_object('trait_id', i % 25, 'description', printf('%.600c', 'x'), 'raw', json_object('equip_type', i % 14)) FROM n`);
    // Every other listing repeats the one before it, so half of them form stacks of two.
    await run(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ${LISTINGS - 1}), l AS (SELECT i, i / 2 AS g FROM n)
        INSERT INTO native_listing_observations
            (server, uid, guild_id, game_item_id, item_name, seller_name, total_price, quantity, guild_name, location, level, quality, trait_id, observed_at, expires_at)
        SELECT 'NA', CAST(5000000 + i AS TEXT), CAST(1 + g % 200 AS TEXT), 1000001 + (g * 7919) % ${ITEMS},
            (SELECT name FROM items WHERE game_item_id = 1000001 + (g * 7919) % ${ITEMS}),
            '@seller' || (g % 9000), 100 + (g * 104729) % 90000, 1, 'Guild ' || (g % 200), 'Town ' || (g % 60), 50,
            1 + (g * 7919) % 5, CASE WHEN g % 2 THEN 18 ELSE 0 END,
            CAST(strftime('%s', 'now') AS INTEGER) - g % 1000000, CAST(strftime('%s', 'now') AS INTEGER) + 1000000 FROM l`);
    await run('COMMIT');
    await new Promise((resolve, reject) => db.close(error => error ? reject(error) : resolve()));
}

(async () => {
    const sandbox = createSandbox();
    try {
        await sandbox.start();
        await sandbox.stop();
        await fill(sandbox.dbPath);
        const started = Date.now();
        const base = `http://127.0.0.1:${await sandbox.start()}`;
        console.log(`${LISTINGS.toLocaleString('en')} listings, ${ITEMS.toLocaleString('en')} items. Start with this data: ${Date.now() - started} ms`);
        for (const [name, search] of Object.entries(SEARCHES)) {
            const times = [];
            let total;
            for (let i = 0; i < RUNS; i++) {
                const start = process.hrtime.bigint();
                const response = await fetch(`${base}/api/market/listings?server=NA&limit=20&${search}`);
                const body = await response.json();
                if (!response.ok) throw new Error(`${name}: ${JSON.stringify(body)}`);
                total = body.total;
                times.push(Number(process.hrtime.bigint() - start) / 1e6);
                if (times.reduce((sum, ms) => sum + ms, 0) > 6000) break;
            }
            times.sort((a, b) => a - b);
            console.log(`${name.padEnd(14)} median ${times[Math.floor(times.length / 2)].toFixed(0).padStart(5)} ms, slowest ${times.at(-1).toFixed(0).padStart(5)} ms, ${total} results`);
        }
    } finally {
        sandbox.dispose();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
