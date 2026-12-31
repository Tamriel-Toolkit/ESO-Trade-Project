const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const { createRateLimits } = require("../rate_limits");

async function withServer(run) {
    const app = express();
    createRateLimits().apply(app);
    app.use((_req, res) => res.json({ ok: true }));
    const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const statuses = async (path, count, method = "GET") => {
        const seen = [];
        for (let i = 0; i < count; i++) {
            const response = await fetch(base + path, { method });
            await response.arrayBuffer();
            seen.push(response.status);
        }
        return seen;
    };
    try { await run(statuses); } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}

test("a page full of icons does not block the next search", () => withServer(async statuses => {
    assert.ok((await statuses("/api/icons/a.png", 150)).every(status => status === 200));
    assert.deepEqual(await statuses("/api/market/listings", 1), [200]);
}));

test("checking who is signed in does not use up sign-in attempts", () => withServer(async statuses => {
    assert.ok((await statuses("/api/auth/me", 20)).every(status => status === 200));
    const attempts = await statuses("/api/auth/login", 11, "POST");
    assert.ok(attempts.slice(0, 10).every(status => status === 200));
    assert.equal(attempts[10], 429);
    assert.deepEqual(await statuses("/api/auth/me", 1), [200]);
}));

test("only GET /api/auth/me is exempt, and the general limit still covers it", () => withServer(async statuses => {
    assert.equal((await statuses("/api/auth/me", 11, "POST"))[10], 429);
    assert.equal((await statuses("/api/auth/me", 90)).at(-1), 429);
}));
