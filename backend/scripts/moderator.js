// Choose who can review reports: npm run moderator -- add NAME, or: npm run moderator -- remove NAME
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { resolveDatabasePath } = require('../database_path');
const { withTransaction } = require('../sqlite_writer');

const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.ESO_TEST_SANDBOX_ROOT);
if (!isTest) {
    dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
}

async function main() {
    const [action, username] = process.argv.slice(2);
    if (!['add', 'remove'].includes(action) || !username) throw new Error('Use: npm run moderator -- add NAME (or remove NAME)');
    const dbPath = resolveDatabasePath(isTest);
    if (!fs.existsSync(dbPath)) throw new Error(`There is no database at ${dbPath}.`);
    await withTransaction(dbPath, async (run, get) => {
        const user = await get('SELECT id, role, suspended_at FROM users WHERE LOWER(username) = LOWER(?)', [username.replace(/^@/, '')]);
        if (!user) throw new Error(`No account is called ${username}.`);
        if (action === 'add' && user.suspended_at) throw new Error(`${username} is suspended. Restore the account first.`);
        const role = action === 'add' ? 'admin' : 'user';
        if (user.role === role) return;
        await run('UPDATE users SET role = ? WHERE id = ?', [role, user.id]);
        await run('INSERT INTO moderation_log (action, user_id) VALUES (?, ?)', [`${action}-moderator`, user.id]);
    });
    console.log(action === 'add' ? `${username} can now review reports.` : `${username} can no longer review reports.`);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
