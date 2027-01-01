const { withTransaction } = require("./sqlite_writer");

const CLASSES = ["Dragonknight", "Sorcerer", "Nightblade", "Warden", "Necromancer", "Templar", "Arcanist"];
const MAX_CHARACTERS = 50;
const refuse = (status, message, code) => Object.assign(new Error(message), { status, code });

/** An ESO account name with its @. Console names can have spaces, so only what can't be a name is refused. */
function accountName(value) {
    const name = typeof value === "string" ? value.trim().replace(/^@/, "") : "";
    // eslint-disable-next-line no-control-regex
    if (!name || name.length > 63 || /[@<>"\u0000-\u001f\u007f]/.test(name)) {
        throw refuse(400, "Enter your ESO account name, like @name. It isn't a character name.");
    }
    return `@${name}`;
}

const characterName = value => {
    if (typeof value !== "string" || !value.trim() || value.length > 160) throw refuse(400, "Invalid character name.");
    return value.trim();
};
const nativeId = value => {
    if (typeof value !== "string" || !/^[1-9]\d{0,19}$/.test(value)) throw refuse(400, "Invalid character ID.");
    return value;
};
const serverName = value => {
    if (!["NA", "EU"].includes(value)) throw refuse(400, "Choose NA or EU.");
    return value;
};

function details({ class: className = null, level = null, alliance = null, master_crafter = null }) {
    if ((className != null && !CLASSES.includes(className)) || (level != null && (!Number.isInteger(level) || level < 1 || level > 50))
        || (alliance != null && ![1, 2, 3].includes(alliance)) || (master_crafter != null && ![0, 1].includes(master_crafter))) {
        throw refuse(400, "Invalid scanner character metadata.");
    }
    return [className, level, alliance, master_crafter];
}

/**
 * The character an upload is about, or null if the person removed it from the site.
 * `from` holds account, server and character_id. Addons before 1.8.0 send only a name, which is looked up among the person's own characters.
 */
async function uploadedCharacter(run, get, userId, name, given, from = {}) {
    name = characterName(name);
    const known = given && details(given);
    let found, accountId = null, native = null;
    if (from.account != null || from.character_id != null) {
        native = nativeId(from.character_id);
        const account = await get("SELECT id FROM game_accounts WHERE user_id = ? AND account_name = ? AND server = ? AND status = 'linked'",
            [userId, accountName(from.account), serverName(from.server)]);
        if (!account) throw refuse(409, "Connect this ESO account on the Characters page first.", "ACCOUNT_NOT_CONNECTED");
        accountId = account.id;
        found = await get("SELECT id, hidden_at FROM characters WHERE game_account_id = ? AND native_id = ?", [accountId, native]);
    } else {
        found = await get("SELECT id, hidden_at FROM characters WHERE user_id = ? AND name = ? ORDER BY native_id IS NULL, id LIMIT 1", [userId, name]);
    }
    if (found?.hidden_at) return null;
    if (found) {
        if (known) {
            await run(`UPDATE characters SET name = ?, class = COALESCE(?, class), level = COALESCE(?, level), alliance = COALESCE(?, alliance),
                master_crafter_unlocked = COALESCE(?, master_crafter_unlocked), last_sync_at = CURRENT_TIMESTAMP WHERE id = ?`, [name, ...known, found.id]);
        }
        return found.id;
    }
    const [className, level, alliance, crafter] = known || [];
    const added = await run(`INSERT INTO characters (user_id, name, class, level, alliance, master_crafter_unlocked, last_sync_at, game_account_id, native_id)
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`, [userId, name, className || "Dragonknight", level || 50, alliance || 1, crafter || 0, accountId, native]);
    return added.lastID;
}

function readRoster({ account, server, captured_at, characters }) {
    if (!Number.isInteger(captured_at) || captured_at < 1) throw refuse(400, "Invalid list time.");
    if (!Array.isArray(characters) || !characters.length || characters.length > MAX_CHARACTERS) throw refuse(400, "Invalid character list.");
    const roster = characters.map(item => {
        if (!item || typeof item !== "object") throw refuse(400, "Invalid character list.");
        const [className, level, alliance] = details(item);
        return { id: nativeId(item.id), name: characterName(item.name), class: className, level, alliance };
    });
    if (new Set(roster.map(item => item.id)).size !== roster.length) throw refuse(400, "Invalid character list.");
    // A PC with a fast clock must not block later lists.
    return { account: accountName(account), server: serverName(server), capturedAt: Math.min(captured_at, Math.floor(Date.now() / 1000)), roster };
}

/** Adds and updates characters. One that is missing from the list is kept, because a list can be old or incomplete. */
async function applyRoster(run, get, userId, accountId, roster, joinByName = false) {
    for (const item of roster) {
        let found = await get("SELECT id FROM characters WHERE game_account_id = ? AND native_id = ?", [accountId, item.id]);
        if (!found && joinByName) {
            found = await get("SELECT id FROM characters WHERE user_id = ? AND game_account_id IS NULL AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1", [userId, item.name]);
            if (found) await run("UPDATE characters SET game_account_id = ?, native_id = ? WHERE id = ?", [accountId, item.id, found.id]);
        }
        if (found) {
            await run("UPDATE characters SET name = ?, class = COALESCE(?, class), level = COALESCE(?, level), alliance = COALESCE(?, alliance) WHERE id = ?",
                [item.name, item.class, item.level, item.alliance, found.id]);
        } else {
            await run(`INSERT INTO characters (user_id, name, class, level, alliance, last_sync_at, game_account_id, native_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
                [userId, item.name, item.class, item.level, item.alliance, accountId, item.id]);
        }
    }
}

/** Gear is removed here too: in older databases it doesn't go with the character. */
async function forgetCharacters(run, where, params) {
    for (const table of ["character_gear", "character_trait_research"]) {
        await run(`DELETE FROM ${table} WHERE character_id IN (SELECT id FROM characters WHERE ${where})`, params);
    }
}

function createGameAccounts({ dbPath, dbGet, dbAll, browserUserId, uploadKeys, uploadLimit, ownCharacter }) {
    const route = handler => async (req, res) => {
        res.set("Cache-Control", "private, no-store");
        try {
            const userId = req.uploadUserId ?? await browserUserId(req);
            if (!userId) throw refuse(401, "Sign in to use your characters.");
            res.json({ success: true, ...await handler(userId, req) });
        } catch (error) {
            res.status(error.status || 500).json({ error: error.message, code: error.code });
        }
    };
    const change = operation => withTransaction(dbPath, operation);
    const owned = async (get, userId, id) => {
        const account = await get("SELECT * FROM game_accounts WHERE id = ? AND user_id = ?", [Number(id), userId]);
        if (!account) throw refuse(404, "ESO account not found.");
        return account;
    };

    function addRoutes(app) {
        app.post("/api/characters/upload-roster", uploadLimit, uploadKeys.requireUploadKey, route((userId, req) => {
            const { account, server, capturedAt, roster } = readRoster(req.body || {});
            return change(async (run, get) => {
                // Older lists can arrive late and must not undo a newer one.
                await run(`INSERT INTO game_accounts (user_id, account_name, server, roster, roster_at) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT (user_id, account_name, server) DO UPDATE SET roster = excluded.roster, roster_at = excluded.roster_at
                    WHERE excluded.roster_at >= roster_at`, [userId, account, server, JSON.stringify(roster), capturedAt]);
                const saved = await get("SELECT id, status, roster_at FROM game_accounts WHERE user_id = ? AND account_name = ? AND server = ?", [userId, account, server]);
                if (saved.status === "linked" && saved.roster_at === capturedAt) await applyRoster(run, get, userId, saved.id, roster);
                return { status: saved.status };
            });
        }));

        app.get("/api/game-accounts", route(async userId => {
            const accounts = await dbAll("SELECT id, account_name, server, status, roster, roster_at FROM game_accounts WHERE user_id = ? ORDER BY account_name, server", [userId]);
            const mine = await dbAll("SELECT id, name, game_account_id, hidden_at FROM characters WHERE user_id = ? ORDER BY id", [userId]);
            const { eso_handle } = await dbGet("SELECT eso_handle FROM users WHERE id = ?", [userId]);
            const loose = new Set(mine.filter(character => !character.game_account_id).map(character => character.name.toLowerCase()));
            return {
                eso_handle,
                accounts: accounts.map(({ roster, ...account }) => {
                    const names = JSON.parse(roster).map(item => item.name);
                    return { ...account, characters: names, existing: names.filter(name => loose.has(name.toLowerCase())) };
                }),
                removed: mine.filter(character => character.hidden_at).map(({ id, name }) => ({ id, name })),
            };
        }));

        app.post("/api/game-accounts/:id/connect", route((userId, req) => change(async (run, get) => {
            const account = await owned(get, userId, req.params.id);
            if (account.status === "linked") return {};
            const others = await get("SELECT 1 FROM game_accounts WHERE user_id = ? AND status = 'linked'", [userId]);
            await run("UPDATE game_accounts SET status = 'linked' WHERE id = ?", [account.id]);
            // The first account says who this person is in the game. Early sign-ups got a made-up name.
            if (!others) await run("UPDATE users SET eso_handle = ? WHERE id = ?", [account.account_name, userId]);
            await applyRoster(run, get, userId, account.id, JSON.parse(account.roster), true);
            return {};
        })));

        // Also how an account is disconnected. Later uploads for it wait on the player's PC.
        app.post("/api/game-accounts/:id/ignore", route((userId, req) => change(async (run, get) => {
            const account = await owned(get, userId, req.params.id);
            await run("UPDATE game_accounts SET status = 'ignored' WHERE id = ?", [account.id]);
            await forgetCharacters(run, "game_account_id = ?", [account.id]);
            await run("DELETE FROM characters WHERE game_account_id = ?", [account.id]);
            return {};
        })));

        // A character from the game would come back with the next upload, so it is hidden instead. Its gear and research are deleted.
        app.delete("/api/characters/:id", ownCharacter, route((userId, req) => change(async run => {
            const { id, native_id } = req.character;
            await forgetCharacters(run, "id = ?", [id]);
            await run(native_id ? "UPDATE characters SET hidden_at = unixepoch(), last_sync_at = NULL WHERE id = ?" : "DELETE FROM characters WHERE id = ?", [id]);
            return {};
        })));

        app.post("/api/characters/:id/restore", ownCharacter, route((userId, req) => change(async run => {
            await run("UPDATE characters SET hidden_at = NULL WHERE id = ?", [req.character.id]);
            return {};
        })));
    }
    return { addRoutes };
}

module.exports = { accountName, createGameAccounts, forgetCharacters, uploadedCharacter };
