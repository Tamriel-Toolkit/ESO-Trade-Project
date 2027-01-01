// Signs in the way a browser does, and makes an upload key the way the settings page does.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

const UPLOADS = ['/api/market/upload-scans', '/api/characters/upload-gear', '/api/characters/upload-traits', '/api/characters/upload-roster'];

/** The session cookie from a sign-in response, ready to send back. */
function sessionCookie(setCookie) {
    const cookie = [setCookie].flat().find(value => /^(__Host-)?eso_session=web_/.test(value || ''));
    assert.ok(cookie, 'sign-in must set the session cookie');
    return cookie.split(';')[0];
}

/** Pass { user_id } for a development account, or { username } to register one. */
async function signIn(base, { user_id, username }, extraHeaders = {}) {
    const json = { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', ...extraHeaders };
    const response = await fetch(base + (user_id ? '/api/dev/bypass-login' : '/api/auth/register'), {
        method: 'POST', headers: json,
        body: JSON.stringify(user_id ? { user_id } : { username, email: `${username}@example.test`, password: randomBytes(24).toString('hex'), eso_handle: `@${username}` }),
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { user } = await response.json();
    const session = { ...json, Cookie: sessionCookie(response.headers.getSetCookie()) };
    const made = await fetch(`${base}/api/upload-keys`, { method: 'POST', headers: session });
    assert.equal(made.status, 201, await made.clone().text());
    const { secret } = await made.json();
    const upload = { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` };
    return { user, secret, session, upload, headers: path => UPLOADS.includes(path) ? upload : session };
}

module.exports = { sessionCookie, signIn };
