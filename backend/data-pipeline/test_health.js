const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const { migrate } = require('../migrations');
const { createHealth } = require('../observability/health');
const { withTransaction } = require('../sqlite_writer');
const { prepareProductionCatalog } = require('../test-support/production-catalog');
const { createSandbox, query } = require('../test-support/sandbox');

const listen = (t, handler) => new Promise(resolve => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
    t.after(() => { server.close(); server.closeAllConnections(); });
});

async function setup(t, options = {}) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    fs.writeFileSync(sandbox.dbPath, '');
    await migrate(sandbox.dbPath, { logger: { log() {} } });
    const iconDirectory = path.join(sandbox.root, 'icons');
    t.mock.method(console, 'error', () => {});
    const create = async () => {
        const app = express();
        const health = createHealth({ dbPath: sandbox.dbPath, iconDirectory, ...options });
        health.routes(app);
        const base = await listen(t, app);
        const ready = async () => { const response = await fetch(`${base}/health/ready`); return [response.status, Object.keys((await response.json()).problems)]; };
        return { health, base, ready };
    };
    return { sandbox, iconDirectory, create };
}

test('ready only between starting and stopping, while live throughout', async t => {
    const { health, base, ready } = await (await setup(t)).create();
    const live = async () => (await fetch(`${base}/health/live`)).status;
    assert.deepEqual(await ready(), [503, ['starting']]);
    health.start();
    assert.deepEqual(await ready(), [200, []]);
    health.stop();
    assert.deepEqual(await ready(), [503, ['stopping']]);
    assert.equal(await live(), 200);
});

test('a read-only database and unusable icon folder are reported', async t => {
    const { sandbox, iconDirectory, create } = await setup(t);
    fs.writeFileSync(iconDirectory, 'not a folder');
    fs.chmodSync(sandbox.dbPath, 0o444);
    const { health, ready } = await create();
    health.start();
    const [status, problems] = await ready();
    fs.chmodSync(sandbox.dbPath, 0o644);
    assert.equal(status, 503);
    assert.deepEqual(problems.sort(), ['database', 'icons']);
});

test('a nearly full disk is reported', async t => {
    const { health, ready } = await (await setup(t, { minimumFreeMb: 1e12 })).create();
    health.start();
    assert.deepEqual(await ready(), [503, ['disk']]);
});

test('a long write does not make the site unhealthy, and checks do not pile up', { timeout: 30000 }, async t => {
    const { sandbox, create } = await setup(t);
    const { health, ready } = await create();
    health.start();
    let finish;
    const writing = withTransaction(sandbox.dbPath, () => new Promise(resolve => { finish = resolve; }));
    const answers = await Promise.all(Array.from({ length: 40 }, ready));
    finish();
    await writing;
    // More than the 32 writers that may queue: the checks shared one place in it.
    assert.ok(answers.every(([status]) => status === 200), JSON.stringify(answers[0]));
});

test('a fault reaches the alert service', async t => {
    const { iconDirectory, create } = await setup(t);
    fs.writeFileSync(iconDirectory, 'not a folder');
    let received;
    const message = new Promise(resolve => { received = resolve; });
    const alerts = await listen(t, (req, res) => { received(`${req.method} ${req.url}`); res.end(); });
    const { health } = await create();
    health.start(`${alerts}/abc`);
    assert.equal(await message, 'POST /abc/fail');
});

test('production logs join up by request ID and keep private details out', async t => {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    await prepareProductionCatalog(sandbox);
    const base = `http://127.0.0.1:${await sandbox.start({ mode: 'production' })}`;
    const id = '11111111-2222-4333-8444-555555555555';
    const password = 'a-very-private-password';
    await fetch(`${base}/api/auth/login?note=private-search`, {
        method: 'POST', body: JSON.stringify({ usernameOrEmail: 'private-name', password }),
        headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', Cookie: '__Host-eso_session=private-cookie', Authorization: 'Bearer private-key' },
    });
    await query(sandbox.dbPath, 'DROP TABLE saved_searches');
    await query(sandbox.dbPath, 'DROP TABLE build_items');
    await query(sandbox.dbPath, 'DROP TABLE user_saved_builds');
    await query(sandbox.dbPath, 'DROP TABLE builds');
    const failed = await fetch(`${base}/api/builds?class=private-search`, { headers: { 'X-Request-ID': id } });
    assert.equal(failed.status, 500);
    assert.equal(failed.headers.get('x-request-id'), id);
    const body = await failed.json();
    assert.equal(body.request_id, id);
    assert.doesNotMatch(body.error, /SQL|table|builds/);
    const replaced = await fetch(`${base}/health/live`, { headers: { 'X-Request-ID': 'made up "id"' } });
    assert.match(replaced.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
    const metrics = await (await fetch(`${base}/metrics`)).text();
    assert.match(metrics, /http_requests_total\{method="GET",route="\/api\/builds",status="500"\} 1/);
    assert.match(metrics, /^database_write_wait_seconds_count \d+$/m);
    assert.match(metrics, /^database_write_seconds_count \d+$/m);
    await sandbox.stop();

    const lines = sandbox.logs.trim().split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
    const about = lines.filter(line => line.request_id === id);
    assert.ok(about.some(line => /no such table: builds/.test(line.error)));
    assert.ok(about.some(line => line.route === '/api/builds' && line.status === 500));
    assert.doesNotMatch(sandbox.logs + metrics, /private-(name|cookie|key|search)|very-private/);
});
