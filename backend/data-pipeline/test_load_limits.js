const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { createIconCache } = require('../icon_cache');
const { createPasswordQueue } = require('../password_queue');
const { hashPassword } = require('../password_helpers');
const { PNG } = require('../test-support/test-image');

const names = count => Array.from({ length: count }, (_, i) => `icon_${i}.png`);
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

function icons(t, options, answer) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eso-icons-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const asked = [];
    t.mock.method(global, 'fetch', async (url, settings) => { asked.push(url.split('/').pop()); return answer(url, settings); });
    return { directory, asked, cache: createIconCache({ directory, listKnown: async () => names(500), ...options }) };
}
const png = () => new Response(PNG, { headers: { 'content-type': 'image/png' } });

test('a flood of different icons keeps to the download and waiting limits', async t => {
    const release = [];
    let most = 0;
    const { cache, asked, directory } = icons(t, { maxActive: 4, maxWaiting: 10 }, () => new Promise(resolve => release.push(() => resolve(png()))));
    const results = Promise.allSettled(names(100).map(name => cache.get(name)));
    await settle();
    assert.equal(asked.length, 4);
    assert.equal(cache.waiting(), 10);
    for (let served = 0; served < 14; served++) {
        while (!release.length) await settle();
        most = Math.max(most, cache.active());
        release.shift()();
    }
    const reasons = (await results).map(result => result.reason?.reason || 'saved');
    assert.equal(most, 4);
    assert.equal(reasons.filter(reason => reason === 'saved').length, 14);
    assert.equal(reasons.filter(reason => reason === 'busy').length, 86);
    assert.equal(cache.active(), 0);
    assert.equal(fs.readdirSync(directory).length, 14);
    // Being turned away is not a failed download, so it can be asked for again at once.
    const again = cache.get('icon_99.png');
    while (!release.length) await settle();
    release.shift()();
    await again;
});

test('an endless response is cut off at the size limit', async t => {
    let sent = 0, closed = false;
    const { cache, directory } = icons(t, { maxBytes: 100000 }, () => new Response(new ReadableStream({
        pull(controller) { sent += 10000; controller.enqueue(Buffer.concat([PNG, Buffer.alloc(10000 - PNG.length)])); },
        cancel() { closed = true; },
    }), { headers: { 'content-type': 'image/png' } }));
    await assert.rejects(cache.get('icon_1.png'), /larger than the limit/);
    assert.ok(closed && sent < 200000, `${sent} bytes were read`);
    assert.deepEqual(fs.readdirSync(directory), []);
});

test('something that only claims to be a PNG is not saved, and is retried later', async t => {
    let time = 0;
    let body = Buffer.from('<svg onload="alert(1)"/>');
    const { cache, asked, directory } = icons(t, { now: () => time }, () => new Response(body, { headers: { 'content-type': 'image/png' } }));
    await assert.rejects(cache.get('icon_1.png'), /not a PNG/);
    await assert.rejects(cache.get('icon_1.png'), /Waiting before/);
    assert.equal(asked.length, 1);
    assert.deepEqual(fs.readdirSync(directory), []);
    time += 61000;
    body = PNG;
    await cache.get('icon_1.png');
    assert.deepEqual(fs.readdirSync(directory), ['icon_1.png']);
});

test('unknown names are not downloaded and do not reread the catalog each time', async t => {
    let time = 0, reads = 0, list = [];
    const { cache, asked } = icons(t, { now: () => time, listKnown: async () => { reads++; return list; } }, png);
    await Promise.allSettled(names(50).map(name => cache.get(name)));
    assert.deepEqual([reads, asked.length], [1, 0]);
    list = names(1);
    await assert.rejects(cache.get('icon_0.png'), { reason: 'unknown' });
    time += 61000;
    await cache.get('icon_0.png');
    assert.deepEqual([reads, asked.length], [2, 1]);
});

test('nothing more is saved once the icon folder is full, and saved icons still work', async t => {
    const { cache, asked } = icons(t, { maxTotalBytes: PNG.length * 2 }, png);
    await cache.get('icon_0.png');
    await cache.get('icon_1.png');
    await assert.rejects(cache.get('icon_2.png'), { reason: 'full' });
    await cache.get('icon_0.png');
    assert.equal(asked.length, 2);
});

test('a burst of sign-ins leaves the server responsive and turns away the overflow', async t => {
    const queue = createPasswordQueue({ maxWaiting: 7 });
    t.after(() => queue.close());
    const stored = hashPassword('right password');
    assert.equal(await queue.verify('right password', stored), true);
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => queue.verify(i ? 'wrong password' : 'right password', stored)));
    delay.disable();
    assert.deepEqual(results.filter(result => result.status === 'fulfilled').map(result => result.value), [true, ...Array(7).fill(false)]);
    const refused = results.filter(result => result.status === 'rejected');
    assert.equal(refused.length, 12);
    assert.ok(refused.every(({ reason }) => reason.status === 503));
    assert.ok(delay.max / 1e6 < 200, `the server paused for ${Math.round(delay.max / 1e6)} ms`);
    assert.match(await queue.hash('new password'), /^\$2[aby]\$12\$/);
});

test('a crashed password worker fails that sign-in and is replaced', async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eso-worker-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    t.mock.method(console, 'error', () => {});
    const workerPath = path.join(directory, 'worker.js');
    fs.writeFileSync(workerPath, `const { parentPort } = require('node:worker_threads');
        parentPort.on('message', ({ password }) => { if (password === 'crash') throw new Error('crash'); parentPort.postMessage('done'); });`);
    const queue = createPasswordQueue({ workerPath });
    t.after(() => queue.close());
    const results = await Promise.allSettled([queue.hash('crash'), queue.hash('fine'), queue.hash('fine')]);
    assert.deepEqual(results.map(result => result.value), [undefined, 'done', 'done']);
    assert.equal(results[0].reason.message, 'The password check failed.');
});
