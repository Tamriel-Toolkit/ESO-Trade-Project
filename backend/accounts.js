const { hashSecret, newSecret } = require("./sessions");
const { withTransaction } = require("./sqlite_writer");
const { eraseAccount, exportAccount, noteDeletion } = require("./account_data");

const RESET_SECONDS = 60 * 60;
const EMAIL_SECONDS = 24 * 60 * 60;
const RESEND_SECONDS = 5 * 60;
const LINK = /^link_[a-f0-9]{64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const refuse = (status, message) => Object.assign(new Error(message), { status });

function newPassword(value) {
    if (typeof value !== "string" || value.length < 8) throw refuse(400, "Password must be at least 8 characters long.");
    if (value.length > 128) throw refuse(400, "Password cannot exceed 128 characters.");
    return value;
}

/** Password and email changes, and downloading or deleting everything in an account. */
function createAccounts({ dbPath, dbGet, dbAll, passwords, mailer, siteUrl, browserUserId, createSession, setSessionCookie, clearSessionCookie }) {
    // The secret follows a #, which browsers never send to a server, so it stays out of every log.
    const link = (page, secret) => `${siteUrl}/${page}#${secret}`;

    /** Returns the secret, or null if a link of this kind was made for the account moments ago. */
    function makeLink(userId, kind, email, seconds) {
        const secret = newSecret("link_");
        return withTransaction(dbPath, async (run, get) => {
            const recent = await get("SELECT 1 FROM account_links WHERE user_id = ? AND kind = ? AND created_at > unixepoch() - ?", [userId, kind, RESEND_SECONDS]);
            if (recent) return null;
            await run("DELETE FROM account_links WHERE (user_id = ? AND kind = ?) OR expires_at <= unixepoch()", [userId, kind]);
            await run("INSERT INTO account_links (token_hash, user_id, kind, email, expires_at) VALUES (?, ?, ?, ?, unixepoch() + ?)",
                [hashSecret(secret), userId, kind, email, seconds]);
            return secret;
        });
    }

    async function sendLink(secret, message) {
        try {
            await mailer.send(message);
        } catch (error) {
            // Nobody has this link, and leaving it would block another try.
            await withTransaction(dbPath, run => run("DELETE FROM account_links WHERE token_hash = ?", [hashSecret(secret)]));
            throw error;
        }
    }

    async function sendEmailLink(user, email) {
        const secret = await makeLink(user.id, "email", email, EMAIL_SECONDS);
        if (!secret) throw refuse(429, "A link was sent a few minutes ago. Check your email, or try again in five minutes.");
        await sendLink(secret, {
            to: email, subject: "Confirm your email for ESO Marketplace",
            text: `Hi ${user.username},\n\nOpen this link to confirm your email address:\n${link("confirm-email", secret)}\n\n`
                + "The link works once, for 24 hours. If you didn't ask for this, ignore this email.\n",
        });
    }

    async function sendReset(email) {
        const user = await dbGet("SELECT id, username, email FROM users WHERE LOWER(email) = ?", [email]);
        const secret = user && await makeLink(user.id, "reset", user.email, RESET_SECONDS);
        if (!secret) return;
        await sendLink(secret, {
            to: user.email, subject: "Reset your ESO Marketplace password",
            text: `Hi ${user.username},\n\nOpen this link to choose a new password:\n${link("reset-password", secret)}\n\n`
                + "The link works once, for one hour. If you didn't ask for this, ignore this email and your password stays the same.\n",
        });
    }

    // Best effort: the change has already happened.
    function notify(user, text) {
        if (mailer.ready) mailer.send({ to: user.email, subject: "Your ESO Marketplace account changed", text: `Hi ${user.username},\n\n${text}\n\nIf this wasn't you, reset your password now: ${siteUrl}/forgot-password\n` }).catch(() => {});
    }

    // Whoever knew the old password may also have signed in or made an upload key with it.
    async function endAccess(run, userId) {
        await run("DELETE FROM sessions WHERE user_id = ?", [userId]);
        await run("DELETE FROM upload_keys WHERE user_id = ?", [userId]);
        await run("DELETE FROM account_links WHERE user_id = ?", [userId]);
    }

    const route = handler => async (req, res) => {
        res.set("Cache-Control", "no-store");
        try {
            await handler(req, res);
        } catch (error) {
            res.status(error.status || 500).json({ error: error.message });
        }
    };

    async function signedInWithPassword(req, password) {
        const userId = await browserUserId(req);
        const user = userId && await dbGet("SELECT id, username, email, password_hash, email_verified_at, created_at FROM users WHERE id = ?", [userId]);
        if (!user) throw refuse(401, "Sign in first.");
        if (typeof password !== "string" || password.length > 128 || !await passwords.verify(password, user.password_hash)) {
            throw refuse(400, "Your current password is wrong.");
        }
        return user;
    }

    function addRoutes(app) {
        app.post("/api/auth/password", route(async (req, res) => {
            const password = newPassword(req.body?.new_password);
            const user = await signedInWithPassword(req, req.body?.password);
            const hash = await passwords.hash(password);
            const session = await withTransaction(dbPath, async run => {
                const { changes } = await run("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?", [hash, user.id, user.password_hash]);
                if (!changes) throw refuse(409, "Your password was just changed somewhere else. Sign in again.");
                await endAccess(run, user.id);
                return createSession(user.id, run);
            });
            setSessionCookie(res, session);
            notify(user, "Your password was changed. Every other device was signed out and your upload keys were removed.");
            res.json({ success: true });
        }));

        app.post("/api/auth/forgot-password", route(async (req, res) => {
            const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
            if (!EMAIL.test(email) || email.length > 255) throw refuse(400, "Enter a valid email address.");
            if (!mailer.ready) throw refuse(503, "Password reset by email isn't available yet.");
            // Answered before looking, so neither the answer nor its timing shows whether the account exists.
            res.json({ success: true });
            sendReset(email).catch(error => console.error("Password reset not sent:", error.message));
        }));

        app.post("/api/auth/reset-password", route(async (req, res) => {
            const password = newPassword(req.body?.new_password);
            const used = refuse(400, "This link has expired or was already used. Ask for a new one.");
            const tokenHash = LINK.test(req.body?.token) && hashSecret(req.body.token);
            const valid = "FROM account_links WHERE token_hash = ? AND kind = 'reset' AND expires_at > unixepoch()";
            if (!tokenHash || !await dbGet(`SELECT 1 ${valid}`, [tokenHash])) throw used;
            const hash = await passwords.hash(password);
            const user = await withTransaction(dbPath, async (run, get) => {
                const found = await get(`DELETE ${valid} RETURNING user_id, email`, [tokenHash]);
                if (!found) throw used;
                // The link was opened from that inbox, so the address is confirmed too, unless it has changed since.
                await run(`UPDATE users SET password_hash = ?, email_verified_at = CASE WHEN email = ? THEN COALESCE(email_verified_at, unixepoch()) ELSE email_verified_at END
                    WHERE id = ?`, [hash, found.email, found.user_id]);
                await endAccess(run, found.user_id);
                return get("SELECT username, email FROM users WHERE id = ?", [found.user_id]);
            });
            notify(user, "Your password was reset. Every device was signed out and your upload keys were removed.");
            res.json({ success: true });
        }));

        // Sends a link to the current address, or to a new one, which replaces it once the link is opened.
        app.post("/api/auth/email", route(async (req, res) => {
            const user = await signedInWithPassword(req, req.body?.password);
            const email = typeof req.body?.email === "string" && req.body.email.trim() ? req.body.email.trim().toLowerCase() : user.email;
            if (!EMAIL.test(email) || email.length > 255) throw refuse(400, "Enter a valid email address.");
            if (email === user.email && user.email_verified_at) throw refuse(400, "This address is already confirmed.");
            if (!mailer.ready) throw refuse(503, "Email isn't available yet.");
            try {
                await sendEmailLink(user, email);
            } catch (error) {
                throw error.status ? error : refuse(502, "The email couldn't be sent. Check the address and try again.");
            }
            res.json({ success: true });
        }));

        app.post("/api/auth/confirm-email", route(async (req, res) => {
            const used = refuse(400, "This link has expired or was already used. Send a new one from your account page.");
            if (!LINK.test(req.body?.token)) throw used;
            const { before, email } = await withTransaction(dbPath, async (run, get) => {
                const found = await get("DELETE FROM account_links WHERE token_hash = ? AND kind = 'email' AND expires_at > unixepoch() RETURNING user_id, email", [hashSecret(req.body.token)]);
                if (!found) throw used;
                const before = await get("SELECT id, username, email FROM users WHERE id = ?", [found.user_id]);
                if (await get("SELECT 1 FROM users WHERE LOWER(email) = ? AND id <> ?", [found.email.toLowerCase(), found.user_id])) throw refuse(409, "Another account already uses this address.");
                await run("UPDATE users SET email = ?, email_verified_at = unixepoch() WHERE id = ?", [found.email, found.user_id]);
                // A reset link sent to the old address must not outlive it.
                if (before.email !== found.email) await run("DELETE FROM account_links WHERE user_id = ?", [found.user_id]);
                return { before, email: found.email };
            });
            if (before.email !== email) notify(before, "Your account now uses a different email address.");
            res.json({ success: true });
        }));

        app.post("/api/auth/export", route(async (req, res) => {
            const user = await signedInWithPassword(req, req.body?.password);
            res.json({ success: true, data: await exportAccount({ dbGet, dbAll }, user.id) });
        }));

        app.post("/api/auth/delete", route(async (req, res) => {
            const user = await signedInWithPassword(req, req.body?.password);
            await withTransaction(dbPath, async (run, get) => {
                if (!await get("SELECT 1 FROM users WHERE id = ? AND password_hash = ?", [user.id, user.password_hash])) throw refuse(409, "Your account was just changed somewhere else. Sign in again.");
                await eraseAccount(run, user.id);
            });
            try {
                noteDeletion(dbPath, user);
            } catch (error) {
                console.error(`Account ${user.id} was deleted but not noted for restores:`, error.message);
            }
            clearSessionCookie(res);
            res.json({ success: true });
        }));
    }
    return { addRoutes, sendEmailLink };
}

module.exports = { createAccounts };
