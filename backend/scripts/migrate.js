// Upgrade the database without starting the site: npm run migrate
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { resolveDatabasePath } = require('../database_path');
const { migrate } = require('../migrations');

const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.ESO_TEST_SANDBOX_ROOT);
if (!isTest) {
    dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
}

async function main() {
    const dbPath = resolveDatabasePath(isTest);
    if (!fs.existsSync(dbPath)) throw new Error(`There is no database at ${dbPath}.`);
    await migrate(dbPath);
}

main().catch(error => {
    console.error(`[DATABASE] Not upgraded: ${error.message}`);
    process.exitCode = 1;
});
