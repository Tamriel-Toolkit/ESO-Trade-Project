// Counts and timings in the Prometheus text format. Labels are fixed names and route patterns, never addresses, users or item IDs.
const BUCKETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const series = new Map();
const gauges = new Map();

const text = labels => Object.entries(labels).map(([name, value]) => `${name}="${String(value).replace(/["\\\n]/g, '_')}"`).join(',');

function metric(name, type) {
    if (!series.has(name)) series.set(name, { type, values: new Map() });
    return series.get(name).values;
}

function count(name, labels = {}) {
    const values = metric(name, 'counter');
    const key = text(labels);
    values.set(key, (values.get(key) || 0) + 1);
}

function time(name, milliseconds, labels = {}) {
    const values = metric(name, 'histogram');
    const key = text(labels);
    if (!values.has(key)) values.set(key, { buckets: BUCKETS.map(() => 0), sum: 0, count: 0 });
    const entry = values.get(key);
    const seconds = milliseconds / 1000;
    BUCKETS.forEach((limit, index) => { if (seconds <= limit) entry.buckets[index]++; });
    entry.sum += seconds;
    entry.count++;
}

/** read() is called whenever the metrics are requested. */
function gauge(name, read) {
    gauges.set(name, read);
}

function render() {
    const lines = [];
    const labelled = (name, key, extra) => [key, extra].filter(Boolean).length ? `${name}{${[key, extra].filter(Boolean).join(',')}}` : name;
    for (const [name, { type, values }] of series) {
        lines.push(`# TYPE ${name} ${type}`);
        for (const [key, value] of values) {
            if (type === 'counter') {
                lines.push(`${labelled(name, key)} ${value}`);
                continue;
            }
            BUCKETS.forEach((limit, index) => lines.push(`${labelled(`${name}_bucket`, key, `le="${limit}"`)} ${value.buckets[index]}`));
            lines.push(`${labelled(`${name}_bucket`, key, 'le="+Inf"')} ${value.count}`);
            lines.push(`${labelled(`${name}_sum`, key)} ${value.sum}`, `${labelled(`${name}_count`, key)} ${value.count}`);
        }
    }
    for (const [name, read] of gauges) {
        const value = read();
        if (Number.isFinite(value)) lines.push(`# TYPE ${name} gauge`, `${name} ${value}`);
    }
    return `${lines.join('\n')}\n`;
}

module.exports = { count, gauge, render, time };
