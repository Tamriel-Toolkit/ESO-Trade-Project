/** Tell a service such as healthchecks.io that all is well, or add /fail. It alerts when messages fail or stop. */
async function heartbeat(url, ok) {
    if (!url) return;
    try {
        const response = await fetch(url.replace(/\/$/, '') + (ok ? '' : '/fail'), { method: 'POST', signal: AbortSignal.timeout(10000) });
        await response.body?.cancel();
    } catch {
        console.warn('The alert service could not be reached.');
    }
}

module.exports = { heartbeat };
