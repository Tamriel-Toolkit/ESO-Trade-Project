const fs = require("node:fs");
const path = require("node:path");

const SOURCE = "https://esoicons.uesp.net/esoui/art/icons/";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HOUR = 60 * 60 * 1000;

const fail = (reason, message) => Object.assign(new Error(message), { reason });

async function readImage(response, maxBytes) {
    if (!response.ok) throw Object.assign(fail("source", `Icon source returned HTTP ${response.status}.`), { missing: response.status === 404 });
    if (!(response.headers.get("content-type") || "").toLowerCase().startsWith("image/")) throw fail("source", "Icon source did not return an image.");
    const chunks = [];
    let size = 0;
    // Leaving this loop early also closes the connection.
    for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxBytes) throw fail("source", "Icon is larger than the limit.");
        chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw fail("source", "Icon is not a PNG.");
    return bytes;
}

/**
 * Saves item icons to disk the first time each one is needed.
 * listKnown() returns every icon name the site can show; nothing else is ever downloaded.
 */
function createIconCache({
    directory, listKnown, maxActive = 6, maxWaiting = 200, maxBytes = 2 * 1024 * 1024, maxTotalBytes = 500 * 1024 * 1024,
    timeoutMs = 10000, refreshMs = 60 * 1000, now = Date.now,
}) {
    const downloads = new Map();
    const waiting = [];
    // Only known names are remembered here, so it can't outgrow the catalog.
    const retryAt = new Map();
    let active = 0;
    let known = new Set();
    let knownAt = -Infinity;
    let loading = null;
    let total = null;

    async function isKnown(filename) {
        if (known.has(filename)) return true;
        if (now() - knownAt >= refreshMs) {
            loading ||= (async () => {
                try { known = new Set(await listKnown()); } finally { knownAt = now(); loading = null; }
            })();
        }
        if (loading) await loading;
        return known.has(filename);
    }

    async function takeSlot() {
        if (active < maxActive) { active++; return; }
        if (waiting.length >= maxWaiting) throw fail("busy", "Too many icons are downloading.");
        await new Promise((resolve, reject) => {
            const entry = { resolve };
            entry.timer = setTimeout(() => {
                waiting.splice(waiting.indexOf(entry), 1);
                reject(fail("busy", "Waited too long to download the icon."));
            }, timeoutMs);
            waiting.push(entry);
        });
    }

    function releaseSlot() {
        const entry = waiting.shift();
        if (!entry) { active--; return; }
        clearTimeout(entry.timer);
        entry.resolve();
    }

    // Adds up what is already saved, and clears files left by an interrupted download.
    async function measure() {
        await fs.promises.mkdir(directory, { recursive: true });
        let size = 0;
        for (const name of await fs.promises.readdir(directory)) {
            const file = path.join(directory, name);
            const info = await fs.promises.stat(file).catch(() => null);
            if (!info?.isFile()) continue;
            if (name.endsWith(".tmp") && Date.now() - info.mtimeMs > HOUR) await fs.promises.rm(file, { force: true });
            else size += info.size;
        }
        return size;
    }

    async function download(filename, target) {
        await takeSlot();
        try {
            total ||= measure().catch(error => { total = null; throw error; });
            if (await total >= maxTotalBytes) throw fail("full", "The icon folder is full.");
            const response = await fetch(SOURCE + filename, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
            const bytes = await readImage(response, maxBytes);
            const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
            try {
                await fs.promises.writeFile(temporary, bytes, { flag: "wx" });
                await fs.promises.rename(temporary, target);
            } catch (error) {
                await fs.promises.rm(temporary, { force: true });
                throw error;
            }
            total = Promise.resolve(await total + bytes.length);
            retryAt.delete(filename);
        } catch (error) {
            if (error.reason !== "full") retryAt.set(filename, now() + (error.missing ? HOUR : refreshMs));
            throw error;
        } finally {
            releaseSlot();
        }
    }

    async function get(filename) {
        const target = path.join(directory, filename);
        try {
            await fs.promises.access(target, fs.constants.R_OK);
            return target;
        } catch {
            // Not saved yet.
        }
        if (!await isKnown(filename)) throw fail("unknown", "No item uses this icon.");
        if (retryAt.get(filename) > now()) throw fail("source", "The last download failed. Waiting before the next try.");
        if (!downloads.has(filename)) {
            downloads.set(filename, download(filename, target).finally(() => downloads.delete(filename)));
        }
        await downloads.get(filename);
        return target;
    }

    return { get, active: () => active, waiting: () => waiting.length };
}

module.exports = { createIconCache };
