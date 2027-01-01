const { withTransaction } = require("./sqlite_writer");

const KINDS = { build: "builds", request: "trade_requests" };
const REASONS = ["spam", "scam", "offensive", "copied", "other"];
const REPORTS_A_DAY = 20;

const refuse = (status, message) => Object.assign(new Error(message), { status });
const wholeNumber = value => Number.isSafeInteger(value) && value > 0;

/** SQL that is false for anything posted by a suspended account. */
const notSuspended = column => `(${column} IS NULL OR ${column} NOT IN (SELECT id FROM users WHERE suspended_at IS NOT NULL))`;

function shortText(name, value) {
    if (value == null) return null;
    if (typeof value !== "string") throw refuse(400, `${name} must be text.`);
    if (value.trim().length > 500) throw refuse(400, `${name} can be up to 500 characters.`);
    return value.trim() || null;
}

function contentFrom(body) {
    if (!Object.hasOwn(KINDS, body?.kind) || !wholeNumber(body.id)) throw refuse(400, "Choose a build or request.");
    return { kind: body.kind, id: body.id, table: KINDS[body.kind] };
}

/** Reports from visitors, and what moderators (accounts with the admin role) do about them. */
function createModeration({ dbPath, dbGet, dbAll, browserUserId }) {
    const route = handler => async (req, res) => {
        res.set("Cache-Control", "private, no-store");
        try {
            await handler(req, res);
        } catch (error) {
            res.status(error.status || 500).json({ error: error.message });
        }
    };

    // Anyone else gets the same answer as for a page that doesn't exist.
    async function moderator(req) {
        const userId = await browserUserId(req);
        const user = userId && await dbGet("SELECT id FROM users WHERE id = ? AND role = 'admin'", [userId]);
        if (!user) throw refuse(404, "Not found.");
        return user.id;
    }

    const log = (run, entry) => run("INSERT INTO moderation_log (moderator_id, action, kind, content_id, user_id, note) VALUES (?, ?, ?, ?, ?, ?)",
        [entry.moderatorId, entry.action, entry.kind ?? null, entry.contentId ?? null, entry.userId ?? null, entry.note ?? null]);

    async function suspend(run, user, moderatorId, note) {
        if (user.role === "admin") throw refuse(400, "Moderators can't be suspended.");
        const { changes } = await run("UPDATE users SET suspended_at = unixepoch() WHERE id = ? AND suspended_at IS NULL", [user.id]);
        for (const table of ["sessions", "upload_keys", "account_links"]) await run(`DELETE FROM ${table} WHERE user_id = ?`, [user.id]);
        // Someone is still waiting for these, so another crafter can take them.
        await run(`UPDATE trade_requests SET status = 'OPEN', claimed_by_user_id = NULL, claimed_by_handle = NULL, claimed_at = NULL, claim_expires_at = NULL
            WHERE claimed_by_user_id = ? AND status = 'IN_PROGRESS'`, [user.id]);
        if (changes) await log(run, { moderatorId, action: "suspend", userId: user.id, note });
    }

    function addRoutes(app) {
        app.post("/api/reports", route(async (req, res) => {
            const userId = await browserUserId(req);
            if (!userId) throw refuse(401, "Sign in to report this.");
            const { kind, id, table } = contentFrom(req.body);
            if (!REASONS.includes(req.body.reason)) throw refuse(400, "Choose a reason.");
            const details = shortText("Details", req.body.details);
            await withTransaction(dbPath, async (run, get) => {
                const content = await get(`SELECT * FROM ${table} WHERE id = ? AND ${notSuspended("user_id")}`, [id]);
                const hidden = kind === "request" && ["CANCELLED", "EXPIRED"].includes(content?.status) && content.claimed_by_user_id !== userId;
                if (!content || hidden) throw refuse(404, "This is no longer here.");
                if (content.user_id === userId) throw refuse(400, "This is your own.");
                if (content.is_curated) throw refuse(400, "This is one of the site's own examples.");
                const today = await get("SELECT COUNT(*) AS count FROM reports WHERE reporter_id = ? AND created_at > unixepoch() - 86400", [userId]);
                if (today.count >= REPORTS_A_DAY) throw refuse(429, "You've sent a lot of reports today. Try again tomorrow.");
                // A second report from the same person changes nothing and isn't an error.
                await run("INSERT OR IGNORE INTO reports (reporter_id, kind, content_id, reason, details) VALUES (?, ?, ?, ?, ?)", [userId, kind, id, req.body.reason, details]);
            });
            res.status(201).json({ success: true });
        }));

        app.get("/api/moderation", route(async (req, res) => {
            await moderator(req);
            const reports = await dbAll(`SELECT r.kind, r.content_id, r.reason, r.details, r.created_at, u.username AS reporter
                FROM reports r JOIN users u ON u.id = r.reporter_id WHERE r.resolved_at IS NULL ORDER BY r.id LIMIT 500`);
            const items = new Map();
            for (const { kind, content_id: id, ...report } of reports) {
                const key = `${kind} ${id}`;
                if (!items.has(key)) {
                    const content = kind === "build"
                        ? await dbGet(`SELECT b.title, b.description AS text, b.source_url AS link, u.username AS owner, u.suspended_at IS NOT NULL AS suspended
                            FROM builds b LEFT JOIN users u ON u.id = b.user_id WHERE b.id = ?`, [id])
                        : await dbGet(`SELECT t.item_name AS title, t.set_name, t.delivery_notes AS text, t.buyer_display_handle AS name, u.username AS owner,
                            u.suspended_at IS NOT NULL AS suspended FROM trade_requests t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ?`, [id]);
                    if (!content) continue;
                    items.set(key, { kind, id, ...content, suspended: Boolean(content.suspended), reports: [] });
                }
                items.get(key).reports.push(report);
            }
            res.json({
                success: true, items: [...items.values()],
                suspended: await dbAll("SELECT username, suspended_at FROM users WHERE suspended_at IS NOT NULL ORDER BY suspended_at DESC"),
                log: await dbAll(`SELECT l.id, l.action, l.kind, l.content_id, l.note, l.created_at, m.username AS moderator, u.username
                    FROM moderation_log l LEFT JOIN users m ON m.id = l.moderator_id LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 50`),
            });
        }));

        app.post("/api/moderation/decide", route(async (req, res) => {
            const moderatorId = await moderator(req);
            const { kind, id, table } = contentFrom(req.body);
            const { action, suspend: alsoSuspend = false } = req.body;
            if (!["keep", "remove"].includes(action) || typeof alsoSuspend !== "boolean" || (action === "keep" && alsoSuspend)) throw refuse(400, "Choose what to do.");
            const note = shortText("The note", req.body.note);
            await withTransaction(dbPath, async (run, get) => {
                const content = await get(`SELECT c.*, u.role AS owner_role FROM ${table} c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?`, [id]);
                if (!content) throw refuse(404, "This was already removed.");
                if (content.is_curated) throw refuse(400, "This is one of the site's own examples.");
                if (alsoSuspend && !content.user_id) throw refuse(400, "The account that posted this was deleted.");
                await log(run, { moderatorId, action, kind, contentId: id, userId: content.user_id, note });
                if (action === "keep") await run("UPDATE reports SET resolved_at = unixepoch() WHERE kind = ? AND content_id = ? AND resolved_at IS NULL", [kind, id]);
                else await run(`DELETE FROM ${table} WHERE id = ?`, [id]);
                if (alsoSuspend) await suspend(run, { id: content.user_id, role: content.owner_role }, moderatorId, note);
            });
            res.json({ success: true });
        }));

        // For accounts nobody has reported, such as one sending false scans.
        app.post("/api/moderation/accounts", route(async (req, res) => {
            const moderatorId = await moderator(req);
            const { username, suspended } = req.body || {};
            if (typeof username !== "string" || typeof suspended !== "boolean") throw refuse(400, "Enter a username.");
            const note = shortText("The note", req.body.note);
            await withTransaction(dbPath, async (run, get) => {
                const user = await get("SELECT id, role FROM users WHERE LOWER(username) = LOWER(?)", [username.trim().replace(/^@/, "")]);
                if (!user) throw refuse(404, "No account has that username.");
                if (suspended) return suspend(run, user, moderatorId, note);
                const { changes } = await run("UPDATE users SET suspended_at = NULL WHERE id = ? AND suspended_at IS NOT NULL", [user.id]);
                if (changes) await log(run, { moderatorId, action: "restore", userId: user.id, note });
            });
            res.json({ success: true });
        }));
    }
    return { addRoutes };
}

module.exports = { createModeration, notSuspended };
