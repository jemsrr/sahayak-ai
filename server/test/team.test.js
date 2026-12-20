// Sign-in sessions, invite links and roles: everything that can be decided without the database.
// The flows themselves are covered by e2e/team-checks.js.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import './helpers.js';

Object.assign(process.env, {
  NODE_ENV: 'production', // in development, every localhost address counts as a dashboard
  CLIENT_URL: 'https://app.example.com/',
  PUBLIC_SERVER_URL: 'http://api.example.com',
});

const { authenticate, signAccessToken } = await import('../src/middleware/auth.js');
const { dashboardOnly, isDashboardOrigin } = await import('../src/middleware/origins.js');
const { cookieOptions, readSessionCookie } = await import('../src/services/sessions.js');
const { outranks, rolesBelow } = await import('../src/utils/roles.js');
const { createSignedToken, readSignedToken } = await import('../src/utils/signedToken.js');

const ID = '665f00000000000000000001';
const secret = process.env.JWT_SECRET;
const request = (headers = {}, secure = false) => ({ headers, secure, host: headers.host, get: (name) => headers[name] });

describe('signed tokens (session cookies and invite links)', () => {
  it('reads back what it created', () => {
    assert.deepEqual(readSignedToken('session', createSignedToken('session', ID, 12)), { id: ID, number: 12 });
    assert.deepEqual(readSignedToken('invite', createSignedToken('invite', ID)), { id: ID, number: 0 });
  });

  it('rejects everything else', () => {
    const token = createSignedToken('session', ID, 1);
    const signature = token.split('.')[2];
    const bad = {
      'made for another purpose': createSignedToken('invite', ID, 1),
      'another id': `665f00000000000000000002.1.${signature}`,
      'another number': `${ID}.2.${signature}`,
      'the number written differently': `${ID}.01.${signature}`,
      'another signature': `${ID}.1.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`,
      'no signature': `${ID}.1.`,
      'extra text': `${token}x`,
      'a line break': `${token}\n`,
    };
    for (const [label, value] of Object.entries(bad)) assert.equal(readSignedToken('session', value), null, label);
    for (const value of [undefined, null, '', 'abc', {}, 'x'.repeat(10_000)]) assert.equal(readSignedToken('session', value), null);
  });
});

describe('access tokens', () => {
  it('last 15 minutes and belong to one session', () => {
    const session = { _id: ID, user: '665f00000000000000000002' };
    const { sub, sid, iat, exp } = jwt.verify(signAccessToken(session), secret);
    assert.deepEqual([sub, sid, exp - iat], [session.user, ID, 900]);
  });

  it('are refused when they were not made by this version of this server, or are too old', async () => {
    const claims = { sub: ID, sid: ID };
    const bad = {
      missing: undefined,
      garbage: 'abc',
      expired: jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 1 }, secret),
      unsigned: jwt.sign(claims, null, { algorithm: 'none' }),
      'signed with another secret': jwt.sign(claims, 'another-secret'),
      'signed with another algorithm': jwt.sign(claims, secret, { algorithm: 'HS512' }),
      'a 7-day token of an older version': jwt.sign({ sub: ID }, secret, { expiresIn: '7d' }),
      'a session cookie': createSignedToken('session', ID),
    };
    for (const [label, token] of Object.entries(bad)) assert.equal(await authenticate(token), null, label);
  });
});

describe('session cookie', () => {
  it('is found between other cookies', () => {
    assert.equal(readSessionCookie(request({ cookie: 'a=1; sahayak_session=abc.1.x; b=2' })), 'abc.1.x');
    assert.equal(readSessionCookie(request({ cookie: 'my_sahayak_session=abc; sahayak_session=' })), '');
    assert.equal(readSessionCookie(request()), '');
  });

  it('stays on this site, and out of reach of scripts', () => {
    assert.deepEqual(cookieOptions(request()), { httpOnly: true, secure: false, sameSite: 'strict', partitioned: false, path: '/api/auth' });
    assert.equal(cookieOptions(request({}, true)).secure, true, 'https');
  });

  it('works for a dashboard on another site, only over https', () => {
    const { sameSite, secure, partitioned, httpOnly } = cookieOptions(request({ 'sec-fetch-site': 'cross-site' }));
    assert.deepEqual({ sameSite, secure, partitioned, httpOnly }, { sameSite: 'none', secure: true, partitioned: true, httpOnly: true });
  });
});

describe('websites that may use the sign-in endpoints', () => {
  it('are the configured dashboard and the one this server hosts', () => {
    assert.equal(isDashboardOrigin('https://app.example.com'), true);
    assert.equal(isDashboardOrigin('http://api.example.com'), true);
    assert.equal(isDashboardOrigin('https://support.example.org', 'support.example.org'), true);
  });

  it('are no others', () => {
    const others = ['https://evil.test', 'https://app.example.com.evil.test', 'http://app.example.com', 'http://localhost:5173', 'null', '', undefined];
    for (const origin of others) {
      assert.equal(isDashboardOrigin(origin, 'support.example.org'), false, String(origin));
      assert.equal(isDashboardOrigin(origin), false, String(origin));
    }
  });

  it('are no localhost addresses in production, unless CLIENT_URL names them', async () => {
    process.env.CLIENT_URL = '';
    const { env } = await import('../src/config/env.js?without-client-url'); // the query makes Node read the settings again
    assert.deepEqual(env.clientUrls, []);
  });

  it('are checked only for requests that come from a web page', () => {
    let passed = 0;
    const next = () => (passed += 1);
    dashboardOnly(request({ host: 'api.example.com' }), null, next);
    dashboardOnly(request({ host: 'api.example.com', origin: 'https://app.example.com' }), null, next);
    assert.equal(passed, 2);
    assert.throws(() => dashboardOnly(request({ host: 'api.example.com', origin: 'https://evil.test' }), null, next), { status: 403 });
    assert.equal(passed, 2);
  });
});

describe('roles', () => {
  it('let people manage only roles below their own', () => {
    assert.deepEqual(rolesBelow('owner'), ['admin', 'agent']);
    assert.deepEqual(rolesBelow('admin'), ['agent']);
    assert.deepEqual(rolesBelow('agent'), []);
    for (const role of ['owner', 'admin', 'agent']) {
      assert.equal(outranks(role, role), false);
      assert.equal(outranks(role, 'owner'), false);
    }
  });
});
