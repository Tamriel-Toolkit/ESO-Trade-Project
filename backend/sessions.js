const crypto = require("node:crypto");

// Secrets are random, so a plain SHA-256 is enough. Only the hash is stored.
const hashSecret = secret => crypto.createHash("sha256").update(secret).digest("hex");
const newSecret = prefix => prefix + crypto.randomBytes(32).toString("hex");

/** Returns a check for the origins a browser may call the API from. */
function allowedOrigins(frontendUrl, production) {
    if (!frontendUrl && production) throw new Error("FRONTEND_URL must be set to the website's https address in production.");
    if (frontendUrl) {
        const url = URL.canParse(frontendUrl) ? new URL(frontendUrl) : null;
        if (!url || url.origin !== frontendUrl || !(production ? ["https:"] : ["http:", "https:"]).includes(url.protocol)) {
            throw new Error("FRONTEND_URL must be an address like https://example.com, with no path or trailing slash (https only in production).");
        }
    }
    return origin => (Boolean(frontendUrl) && origin === frontendUrl) || (!production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
}

/**
 * Stops other websites from changing anything with a visitor's cookie.
 * A page can only add either header here after the browser has asked us (CORS),
 * and we only say yes to our own website. The scan watcher sends no Origin.
 */
function guardWrites(originAllowed) {
    return (req, res, next) => {
        const origin = req.get("Origin");
        if (origin && !originAllowed(origin)) return res.status(403).json({ error: "This website can't use the API." });
        if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.get("X-ESO-CSRF") === "1" || req.get("Authorization")) return next();
        return res.status(403).json({ error: "The X-ESO-CSRF header is missing." });
    };
}

const UPLOAD_KEYS_SQL = `CREATE TABLE IF NOT EXISTS upload_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL,
    last_used_at INTEGER
)`;
const KEY_LIFETIME = 90 * 86400;
const MAX_KEYS = 5;
const KEY_COLUMNS = "id, created_at, expires_at, last_used_at";

/** Upload keys let the scan watcher send scans, gear and research, and nothing else. */
function createUploadKeys({ dbGet, dbAll, dbRun, dbWrite, browserUserId, isBcryptHash }) {
    async function signedIn(req, res, next) {
        res.set("Cache-Control", "private, no-store");
        req.userId = await browserUserId(req);
        return req.userId ? next() : res.status(401).json({ error: "Sign in to manage upload keys." });
    }

    /** Only the upload routes use this, and they accept nothing else. */
    async function requireUploadKey(req, res, next) {
        const match = /^Bearer (upload_[a-f0-9]{64})$/.exec(req.get("Authorization") || "");
        const key = match && await dbGet(`SELECT k.id, k.user_id, k.last_used_at, u.password_hash
            FROM upload_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.expires_at > unixepoch()`, [hashSecret(match[1])]);
        if (!key || !isBcryptHash(key.password_hash)) {
            return res.status(401).json({ code: "UPLOAD_KEY_REQUIRED", error: "The upload key is missing, expired or removed. Make a new one in Settings on the website." });
        }
        if (!key.last_used_at || key.last_used_at < Date.now() / 1000 - 3600) {
            await dbRun("UPDATE upload_keys SET last_used_at = unixepoch() WHERE id = ?", [key.id]);
        }
        req.uploadUserId = key.user_id;
        return next();
    }

    function addRoutes(app) {
        app.get("/api/upload-keys", signedIn, async (req, res) => {
            res.json({ success: true, keys: await dbAll(`SELECT ${KEY_COLUMNS} FROM upload_keys WHERE user_id = ? ORDER BY id`, [req.userId]) });
        });

        app.post("/api/upload-keys", signedIn, async (req, res) => {
            await dbRun("DELETE FROM upload_keys WHERE user_id = ? AND expires_at <= unixepoch()", [req.userId]);
            const secret = newSecret("upload_");
            const key = await dbWrite(`INSERT INTO upload_keys (user_id, key_hash, expires_at)
                SELECT ?, ?, unixepoch() + ${KEY_LIFETIME} WHERE (SELECT COUNT(*) FROM upload_keys WHERE user_id = ?) < ${MAX_KEYS}
                RETURNING ${KEY_COLUMNS}`, [req.userId, hashSecret(secret), req.userId]);
            if (!key) return res.status(409).json({ error: `You can have ${MAX_KEYS} upload keys. Remove one first.` });
            return res.status(201).json({ success: true, key, secret });
        });

        // The old secret stops working in the same statement that stores the new one.
        app.post("/api/upload-keys/:id/replace", signedIn, async (req, res) => {
            const secret = newSecret("upload_");
            const key = await dbWrite(`UPDATE upload_keys SET key_hash = ?, created_at = unixepoch(), expires_at = unixepoch() + ${KEY_LIFETIME}, last_used_at = NULL
                WHERE id = ? AND user_id = ? RETURNING ${KEY_COLUMNS}`, [hashSecret(secret), req.params.id, req.userId]);
            return key ? res.json({ success: true, key, secret }) : res.status(404).json({ error: "Upload key not found." });
        });

        app.delete("/api/upload-keys/:id", signedIn, async (req, res) => {
            const { changes } = await dbRun("DELETE FROM upload_keys WHERE id = ? AND user_id = ?", [req.params.id, req.userId]);
            return changes ? res.json({ success: true }) : res.status(404).json({ error: "Upload key not found." });
        });
    }
    return { requireUploadKey, addRoutes };
}

module.exports = { UPLOAD_KEYS_SQL, allowedOrigins, createUploadKeys, guardWrites, hashSecret, newSecret };
