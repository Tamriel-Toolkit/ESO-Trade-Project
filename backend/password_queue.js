const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { isBcryptHash } = require("./password_helpers");
const metrics = require("./observability/metrics");

/**
 * Checks passwords one at a time on another thread, so sign-ins never hold up other requests.
 * One check takes about a quarter of a second, so a full queue is a wait of about five seconds.
 */
function createPasswordQueue({ maxWaiting = 20, workerPath = path.join(__dirname, "password_worker.js") } = {}) {
    const waiting = [];
    let worker = null;
    let current = null;

    function finish(error, value) {
        const job = current;
        current = null;
        if (job) {
            metrics.time("password_seconds", Date.now() - job.at);
            metrics.count("passwords_total", { result: error ? "failed" : "done" });
            if (error) job.reject(error); else job.resolve(value);
        }
        next();
    }

    function start() {
        const started = new Worker(workerPath);
        // Both events can follow one crash. Only the first may finish the job or start another worker.
        const failed = error => {
            if (worker !== started) return;
            worker = null;
            console.error("Password worker stopped:", error);
            finish(new Error("The password check failed."));
        };
        started.on("message", value => finish(null, value));
        started.on("error", failed);
        started.on("exit", code => failed(new Error(`exit code ${code}`)));
        return started;
    }

    function next() {
        if (current) return;
        current = waiting.shift() || null;
        if (!current) {
            worker?.unref();
            return;
        }
        worker ||= start();
        worker.ref();
        worker.postMessage(current.message);
    }

    function add(message) {
        if (waiting.length >= maxWaiting) {
            metrics.count("passwords_total", { result: "busy" });
            return Promise.reject(Object.assign(new Error("Too many people are signing in. Try again in a few seconds."), { status: 503 }));
        }
        return new Promise((resolve, reject) => {
            waiting.push({ message, resolve, reject, at: Date.now() });
            next();
        });
    }

    return {
        hash: password => add({ kind: "hash", password }),
        verify: (password, storedHash) => password && isBcryptHash(storedHash)
            ? add({ kind: "verify", password, storedHash }) : Promise.resolve(false),
        waiting: () => waiting.length + (current ? 1 : 0),
        close: () => { const running = worker; worker = null; return running?.terminate(); },
    };
}

module.exports = { createPasswordQueue };
