// One log line per request, joined to the web server's log by its request ID.
const { randomUUID } = require('node:crypto');
const util = require('node:util');
const metrics = require('./metrics');

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let active = 0;

/** In production every line of output is one JSON object. */
function useJsonLogs() {
    for (const [method, level] of [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'error']]) {
        console[method] = (...parts) => {
            const [first] = parts;
            const fields = parts.length === 1 && first && Object.getPrototypeOf(first) === Object.prototype ? first : { message: util.format(...parts) };
            process[level === 'error' ? 'stderr' : 'stdout'].write(`${JSON.stringify({ time: new Date().toISOString(), level, ...fields })}\n`);
        };
    }
}

function requestLog(production) {
    metrics.gauge('http_requests_active', () => active);
    return (req, res, next) => {
        const started = performance.now();
        // Only the web server in front can reach the API, and it always sets this.
        const id = REQUEST_ID.test(req.get('X-Request-ID') || '') ? req.get('X-Request-ID') : randomUUID();
        res.set('X-Request-ID', id);
        active++;

        // Unexpected errors can describe the database. Log them and send only the ID.
        const json = res.json.bind(res);
        res.json = body => {
            if (res.statusCode !== 500 || !body?.error) return json(body);
            console.error({ message: 'Request failed', request_id: id, error: String(body.error) });
            return json({ ...body, error: 'Something went wrong on our side. Try again in a moment.', request_id: id });
        };

        res.once('close', () => {
            active--;
            // The route's pattern, not the address: addresses hold IDs and searches.
            const route = req.route ? req.route.path : 'none';
            const milliseconds = performance.now() - started;
            const status = res.writableFinished ? res.statusCode : 'cut_off';
            metrics.count('http_requests_total', { method: req.method, route, status });
            metrics.time('http_request_seconds', milliseconds, { method: req.method, route });
            if (production) console.log({ message: 'Request', request_id: id, method: req.method, route, status, ms: Math.round(milliseconds) });
        });
        next();
    };
}

module.exports = { requestLog, useJsonLogs };
