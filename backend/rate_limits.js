const { rateLimit } = require("express-rate-limit");

const ONE_MINUTE = 60 * 1000;

function limiter(limit, error, skip) {
    return rateLimit({ windowMs: ONE_MINUTE, limit, standardHeaders: true, legacyHeaders: true, skip, message: { error } });
}

// All limits are per IP address, per minute.
function createRateLimits(skipAll = () => false) {
    const general = limiter(100, "Too many requests. Try again in a minute.", skipAll);
    // A page of results loads one icon per row. Sharing the general limit let
    // one page of results block the next search.
    const icons = limiter(600, "Too many icon requests. Try again in a minute.", skipAll);
    // Every page load asks who is signed in. That is not a sign-in attempt, and
    // counting it made people look signed out after ten page loads.
    const auth = limiter(10, "Too many sign-in attempts. Try again in a minute.",
        req => skipAll() || (req.method === "GET" && req.path === "/me"));
    const batchUpload = limiter(10, "Too many uploads. Try again in a minute.", skipAll);

    return {
        batchUpload,
        apply(app) {
            app.use("/api/icons/", icons);
            app.use("/api/", (req, res, next) => req.path.startsWith("/icons/") ? next() : general(req, res, next));
            app.use("/api/auth/", auth);
        },
    };
}

module.exports = { createRateLimits };
