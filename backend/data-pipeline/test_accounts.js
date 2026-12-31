const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const { createMailer } = require('../mailer');
const { hashSecret } = require('../sessions');
const { createSandbox, query } = require('../test-support/sandbox');
const { sessionCookie } = require('../test-support/session');

// A mail server that keeps what it is given, so these tests use the same path as a real provider.
async function mailServer(t, { refuse = false } = {}) {
    const messages = [];
    const server = net.createServer(socket => {
        let data = null;
        let buffer = '';
        socket.on('error', () => {});
        socket.write('220 test\r\n');
        socket.on('data', chunk => {
            buffer += chunk;
            for (let end; (end = buffer.indexOf('\r\n')) >= 0;) {
                const line = buffer.slice(0, end);
                buffer = buffer.slice(end + 2);
                if (data) {
                    if (line === '.') { messages.push(data.join('\n')); data = null; socket.write('250 ok\r\n'); } else data.push(line);
                } else if (/^DATA/i.test(line)) { data = []; socket.write('354 go\r\n'); }
                else if (/^RCPT/i.test(line) && refuse) socket.write('550 no such mailbox\r\n');
                else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
                else socket.write('250 ok\r\n');
            }
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    return { messages, url: `smtp://127.0.0.1:${server.address().port}` };
}

async function until(check, label) {
    for (let i = 0; i < 200; i++) {
        const value = check();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`Never happened: ${label}`);
}

async function site(t, { mail = true, refuse } = {}) {
    const sandbox = createSandbox();
    t.after(() => sandbox.dispose());
    const inbox = await mailServer(t, { refuse });
    const base = `http://127.0.0.1:${await sandbox.start({ env: mail ? { SMTP_URL: inbox.url, MAIL_FROM: 'ESO Marketplace <no-reply@example.test>' } : {} })}`;
    const post = async (path, body, cookie) => {
        const response = await fetch(base + path, { method: 'POST', body: JSON.stringify(body || {}),
            headers: { 'Content-Type': 'application/json', 'X-ESO-CSRF': '1', ...(cookie ? { Cookie: cookie } : {}) } });
        return { status: response.status, body: await response.json(), cookies: response.headers.getSetCookie() };
    };
    const me = async cookie => { const response = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } }); return response.ok ? (await response.json()).user : response.status; };
    const register = async name => sessionCookie((await post('/api/auth/register', { username: name, email: `${name}@example.test`, password: 'first password' })).cookies);
    const login = (name, password) => post('/api/auth/login', { usernameOrEmail: name, password });
    const mailTo = (address, subject) => until(() => inbox.messages.find(text => text.includes(`To: ${address}`) && text.includes(subject)), `${subject} to ${address}`);
    const secret = text => /#(link_[a-f0-9]{64})/.exec(text.replace(/=\n/g, ''))[1];
    const sql = (text, params) => query(sandbox.dbPath, text, params);
    return { sandbox, inbox, post, me, register, login, mailTo, secret, sql, base };
}

test('a forgotten password is reset once, which ends everything the old one allowed', async t => {
    const { post, me, register, login, mailTo, secret, sql, inbox } = await site(t);
    const session = await register('Forgetful');
    await mailTo('forgetful@example.test', 'Confirm your email');
    assert.equal((await post('/api/upload-keys', {}, session)).status, 201);

    const known = await post('/api/auth/forgot-password', { email: 'Forgetful@example.test' });
    const unknown = await post('/api/auth/forgot-password', { email: 'nobody@example.test' });
    assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
    const text = await mailTo('forgetful@example.test', 'Reset your');
    assert.ok(text.includes('http://localhost:5173/reset-password#link_'));
    const token = secret(text);
    assert.deepEqual((await sql("SELECT token_hash FROM account_links WHERE kind = 'reset'")).map(row => row.token_hash), [hashSecret(token)]);

    // Asking again straight away sends nothing more, and nobody without an account gets mail.
    await post('/api/auth/forgot-password', { email: 'forgetful@example.test' });
    const tampered = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0');
    for (const wrong of [tampered, hashSecret(token), '', null, { $ne: 1 }]) assert.equal((await post('/api/auth/reset-password', { token: wrong, new_password: 'second password' })).status, 400);
    assert.equal((await post('/api/auth/reset-password', { token, new_password: 'short' })).status, 400);

    const race = await Promise.all([1, 2, 3].map(n => post('/api/auth/reset-password', { token, new_password: `second password ${n}` })));
    assert.deepEqual(race.map(result => result.status).sort(), [200, 400, 400]);
    assert.ok(race.every(result => result.cookies.length === 0), 'a reset does not sign anyone in');
    assert.equal(await me(session), 401);
    assert.equal((await sql('SELECT COUNT(*) AS n FROM upload_keys'))[0].n, 0);
    assert.equal((await login('Forgetful', 'first password')).status, 401);
    const winner = race.findIndex(result => result.status === 200) + 1;
    const again = await login('Forgetful', `second password ${winner}`);
    assert.equal(again.status, 200);
    assert.equal((await me(sessionCookie(again.cookies))).email_verified, 1, 'the link proved the address');
    assert.equal(inbox.messages.filter(message => message.includes('Reset your')).length, 1);
    assert.ok(!inbox.messages.some(message => message.includes('nobody@') || message.includes('second password')));
});

test('an expired link does nothing', async t => {
    const { post, register, login, mailTo, secret, sql } = await site(t);
    await register('Late');
    await post('/api/auth/forgot-password', { email: 'late@example.test' });
    const token = secret(await mailTo('late@example.test', 'Reset your'));
    const confirm = secret(await mailTo('late@example.test', 'Confirm your email'));
    await sql('UPDATE account_links SET expires_at = unixepoch() - 1');
    assert.equal((await post('/api/auth/reset-password', { token, new_password: 'second password' })).status, 400);
    assert.equal((await post('/api/auth/confirm-email', { token: confirm })).status, 400);
    // Links of one kind can't be used as the other.
    await sql("UPDATE account_links SET expires_at = unixepoch() + 600");
    assert.equal((await post('/api/auth/reset-password', { token: confirm, new_password: 'second password' })).status, 400);
    assert.equal((await login('Late', 'first password')).status, 200);
});

test('changing a password needs the old one and signs out every other device', async t => {
    const { post, me, register, login, mailTo } = await site(t);
    const phone = await register('Changer');
    const desktop = sessionCookie((await login('Changer', 'first password')).cookies);
    assert.equal((await post('/api/auth/password', { password: 'first password', new_password: 'second password' })).status, 401);
    assert.equal((await post('/api/auth/password', { password: 'wrong', new_password: 'second password' }, desktop)).status, 400);
    assert.notEqual(await me(phone), 401);
    const changed = await post('/api/auth/password', { password: 'first password', new_password: 'second password' }, desktop);
    assert.equal(changed.status, 200);
    assert.deepEqual([await me(phone), await me(desktop)], [401, 401]);
    assert.equal((await me(sessionCookie(changed.cookies))).username, 'Changer');
    assert.equal((await login('Changer', 'first password')).status, 401);
    await mailTo('changer@example.test', 'account changed');
});

test('an address changes only when the link sent to it is opened', async t => {
    const { post, me, register, mailTo, secret, sql } = await site(t);
    const session = await register('Mover');
    await register('Taken');
    const confirm = secret(await mailTo('mover@example.test', 'Confirm your email'));
    assert.equal((await post('/api/auth/confirm-email', { token: confirm })).status, 200);
    assert.equal((await me(session)).email_verified, 1);
    assert.equal((await post('/api/auth/email', { password: 'first password' }, session)).status, 400, 'already confirmed');
    assert.equal((await post('/api/auth/email', { password: 'wrong', email: 'new@example.test' }, session)).status, 400);
    assert.equal((await post('/api/auth/email', { password: 'first password', email: 'New@example.test' }, session)).status, 200);
    assert.equal((await post('/api/auth/email', { password: 'first password', email: 'other@example.test' }, session)).status, 429);
    assert.equal((await me(session)).email, 'mover@example.test');
    // A reset link sent to the old address stops working once the address changes.
    await post('/api/auth/forgot-password', { email: 'mover@example.test' });
    const reset = secret(await mailTo('mover@example.test', 'Reset your'));
    assert.equal((await post('/api/auth/confirm-email', { token: secret(await mailTo('new@example.test', 'Confirm your email')) })).status, 200);
    assert.equal((await me(session)).email, 'new@example.test');
    await mailTo('mover@example.test', 'account changed');
    assert.equal((await post('/api/auth/reset-password', { token: reset, new_password: 'second password' })).status, 400);
    // Someone else's address is refused when the link is opened, not before, so it can't be used to look up accounts.
    assert.equal((await post('/api/auth/email', { password: 'first password', email: 'taken@example.test' }, session)).status, 200);
    const stolen = `link_${'a'.repeat(64)}`;
    await sql("UPDATE account_links SET token_hash = ? WHERE email = 'taken@example.test' AND user_id = (SELECT id FROM users WHERE username = 'Mover')", [hashSecret(stolen)]);
    assert.equal((await post('/api/auth/confirm-email', { token: stolen })).status, 409);
});

test('without a mail service, or when it refuses, nothing claims to have been sent', async t => {
    const none = await site(t, { mail: false });
    const session = await none.register('NoMail');
    const missing = await none.post('/api/auth/forgot-password', { email: 'nomail@example.test' });
    assert.deepEqual([missing.status, missing.body.error], [503, "Password reset by email isn't available yet."]);
    assert.equal((await none.post('/api/auth/email', { password: 'first password' }, session)).status, 503);
    const refusing = await site(t, { refuse: true });
    const other = await refusing.register('Refused');
    let result;
    // The email sent on registering may still be failing.
    for (let i = 0; i < 40 && (!result || result.status === 429); i++) result = await refusing.post('/api/auth/email', { password: 'first password' }, other);
    assert.deepEqual([result.status, result.body.error], [502, "The email couldn't be sent. Check the address and try again."]);
    assert.equal((await refusing.sql('SELECT COUNT(*) AS n FROM account_links'))[0].n, 0, 'so it can be asked for again');
});

test('the mailer retries, gives up, keeps to its hourly limit and never logs addresses', async t => {
    const logged = [];
    t.mock.method(console, 'error', (...parts) => logged.push(parts.join(' ')));
    let failures = 2, tries = 0, time = 0;
    const transport = { sendMail: async () => { tries++; if (failures-- > 0) throw Object.assign(new Error('to someone@example.test'), { code: 'ETIMEDOUT' }); } };
    const mailer = createMailer({ from: 'x@example.test', transport, retryMs: [1, 1], maxPerHour: 3, now: () => time });
    await mailer.send({ to: 'someone@example.test' });
    assert.equal(tries, 3);
    failures = 99;
    await assert.rejects(mailer.send({}), /could not be sent/);
    failures = 0;
    await mailer.send({});
    await assert.rejects(mailer.send({}), /hourly/);
    time += 3600001;
    await mailer.send({});
    assert.ok(logged.length === 2 && !logged.join().includes('someone@'));
    assert.throws(() => createMailer({ url: 'https://mail.example.test', from: 'x' }), /SMTP_URL must look like/);
    assert.throws(() => createMailer({ url: 'smtps://mail.example.test' }), /MAIL_FROM/);
    assert.equal(createMailer({}).ready, false);
});
