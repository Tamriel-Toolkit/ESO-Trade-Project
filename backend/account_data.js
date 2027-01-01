const fs = require("node:fs");
const path = require("node:path");
const { withTransaction } = require("./sqlite_writer");
const { forgetCharacters } = require("./game_accounts");

const GONE = "Deleted account";

/** Everything stored about one account, without secrets or other people's details. */
async function exportAccount({ dbGet, dbAll }, userId) {
    const mine = (sql, params = [userId]) => dbAll(sql, params);
    const ofCharacters = (columns, table, join = "") => mine(
        `SELECT c.name AS character, ${columns} FROM ${table} t JOIN characters c ON c.id = t.character_id ${join} WHERE c.user_id = ? ORDER BY c.id`);
    const builds = await mine("SELECT id, title, description, class, role, author, source_url, created_at FROM builds WHERE user_id = ? ORDER BY id");
    for (const build of builds) build.items = await mine("SELECT slot_name, item_name, set_name FROM build_items WHERE build_id = ? ORDER BY slot_id", [build.id]);
    return {
        exported_at: new Date().toISOString(),
        account: await dbGet("SELECT username, email, email_verified_at, eso_handle, role, created_at FROM users WHERE id = ?", [userId]),
        sessions: await mine("SELECT created_at, expires_at FROM sessions WHERE user_id = ?"),
        upload_keys: await mine("SELECT created_at, expires_at, last_used_at FROM upload_keys WHERE user_id = ?"),
        saved_searches: await mine("SELECT name, filter_params, is_pinned, created_at FROM saved_searches WHERE user_id = ?"),
        game_accounts: (await mine("SELECT account_name, server, status, roster, roster_at FROM game_accounts WHERE user_id = ? ORDER BY id"))
            .map(({ roster, ...account }) => ({ ...account, characters: JSON.parse(roster) })),
        characters: await mine("SELECT name, class, level, alliance, last_sync_at FROM characters WHERE user_id = ? ORDER BY id"),
        gear: await ofCharacters("t.slot_id, t.item_name, t.item_link, t.quality, t.trait_name, t.set_name, t.enchantment_description, t.updated_at", "character_gear"),
        research: await ofCharacters("t.crafting_type, t.equipment_type, t.trait_name, t.research_status, t.started_at, t.completes_at", "character_trait_research"),
        known_items: await ofCharacters("t.game_item_id, i.name, t.is_known, t.learned_at", "knowledge", "LEFT JOIN items i ON i.game_item_id = t.game_item_id"),
        inventory: await ofCharacters("t.game_item_id, i.name, t.quantity", "user_inventory", "LEFT JOIN items i ON i.game_item_id = t.game_item_id"),
        watchlist: await ofCharacters("t.game_item_id, i.name, t.target_price, t.created_at", "watchlists", "LEFT JOIN items i ON i.game_item_id = t.game_item_id"),
        builds,
        saved_builds: await mine("SELECT b.id, b.title FROM user_saved_builds s JOIN builds b ON b.id = s.build_id WHERE s.user_id = ?"),
        reports: await mine("SELECT kind, content_id, reason, details, created_at, resolved_at FROM reports WHERE reporter_id = ? ORDER BY id"),
        requests: await mine(`SELECT request_type, server, buyer_display_handle, item_name, quantity, quality, trait_name, style_name, set_name, offered_gold_price,
            delivery_notes, status, created_at, expires_at, fulfilled_at FROM trade_requests WHERE user_id = ? ORDER BY id`),
        // The notes and name on these belong to the person who asked.
        claimed_requests: await mine("SELECT request_type, server, item_name, quantity, offered_gold_price, status, claimed_at, fulfilled_at FROM trade_requests WHERE claimed_by_user_id = ? ORDER BY id"),
    };
}

/** Removes an account. Orders someone else took part in stay, without this person's name or notes. */
async function eraseAccount(run, userId) {
    await run("DELETE FROM trade_requests WHERE user_id = ? AND claimed_by_user_id IS NULL", [userId]);
    await run(`UPDATE trade_requests SET buyer_display_handle = ?, buyer_character_id = NULL, delivery_notes = NULL,
        status = CASE WHEN status IN ('IN_PROGRESS', 'COMPLETED') THEN 'CANCELLED' ELSE status END WHERE user_id = ?`, [GONE, userId]);
    // Someone is still waiting for these, so another crafter can take them.
    await run(`UPDATE trade_requests SET status = 'OPEN', claimed_by_user_id = NULL, claimed_by_handle = NULL, claimed_at = NULL, claim_expires_at = NULL
        WHERE claimed_by_user_id = ? AND status = 'IN_PROGRESS'`, [userId]);
    await run("UPDATE trade_requests SET claimed_by_handle = ? WHERE claimed_by_user_id = ?", [GONE, userId]);
    await run("DELETE FROM builds WHERE user_id = ? AND is_curated = 0", [userId]);
    await forgetCharacters(run, "user_id = ?", [userId]);
    await run("DELETE FROM characters WHERE user_id = ?", [userId]);
    // Sessions, upload keys, links, saved searches and saved builds go with the account.
    return run("DELETE FROM users WHERE id = ?", [userId]);
}

/** Deletions are also noted beside the database, because restoring a backup brings accounts back. */
const deletedFile = dbPath => path.join(path.dirname(dbPath), "deleted-accounts.txt");

function noteDeletion(dbPath, user) {
    fs.appendFileSync(deletedFile(dbPath), `${user.id}\t${user.created_at}\n`, { mode: 0o600, flush: true });
}

async function reapplyDeletions(dbPath) {
    if (!fs.existsSync(deletedFile(dbPath))) return 0;
    const lines = fs.readFileSync(deletedFile(dbPath), "utf8").split("\n").filter(Boolean).map(line => line.split("\t"));
    return withTransaction(dbPath, async (run, get) => {
        let count = 0;
        for (const [id, createdAt] of lines) {
            // A restored database can give an old number to a new account, so the creation time has to match too.
            if (!await get("SELECT 1 FROM users WHERE id = ? AND created_at = ?", [id, createdAt])) continue;
            await eraseAccount(run, Number(id));
            count++;
        }
        if (count) console.log(`[ACCOUNTS] Deleted ${count} account(s) again that a restored backup had brought back.`);
        return count;
    });
}

module.exports = { eraseAccount, exportAccount, noteDeletion, reapplyDeletions };
