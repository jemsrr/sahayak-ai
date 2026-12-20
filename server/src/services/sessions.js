// Dashboard sign-ins. Each signed-in browser has two things:
//   - a session cookie: lasts 30 days from its last use, can't be read by scripts (httpOnly), only goes to /api/auth
//   - an access token: lasts 15 minutes, kept in the page's memory, sent as "Authorization: Bearer …"
// The cookie can only fetch new access tokens. So a script injected into the dashboard finds no long-lived login
// to steal, and another website can't make a signed-in browser change anything through the API.
import { env } from '../config/env.js';
import { Session } from '../models/Session.js';
import { disconnectSession } from '../sockets/index.js';
import { createSignedToken, readSignedToken } from '../utils/signedToken.js';

const COOKIE = 'sahayak_session';
const SESSION_MS = 30 * 24 * 60 * 60_000;
const OVERLAP_MS = 60_000;

const sessionEnd = () => new Date(Date.now() + SESSION_MS);

/** The token in the request's session cookie, or ''. */
export function readSessionCookie(req) {
  const found = (req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE}=`));
  return found ? found.slice(COOKIE.length + 1) : '';
}

export function cookieOptions(req) {
  // True when the dashboard is hosted on another site than this API. Browsers then need a cross-site cookie.
  // Scripts can't fake this header, and other websites are turned away by dashboardOnly (middleware/origins.js).
  const crossSite = req.get('sec-fetch-site') === 'cross-site';
  return {
    httpOnly: true,
    secure: crossSite || req.secure || env.publicServerUrl.startsWith('https://'),
    sameSite: crossSite ? 'none' : 'strict',
    partitioned: crossSite,
    path: '/api/auth',
  };
}

export function setSessionCookie(req, res, session) {
  res.cookie(COOKIE, createSignedToken('session', session._id, session.renewals), { ...cookieOptions(req), expires: session.expiresAt });
}

export const clearSessionCookie = (req, res) => res.clearCookie(COOKIE, cookieOptions(req));

/** Signs a browser in. Replaces the session it had before, if any. */
export async function startSession(req, res, user) {
  await endCookieSession(req);
  const session = await Session.create({ user: user._id, expiresAt: sessionEnd() });
  setSessionCookie(req, res, session);
  return session;
}

/**
 * Checks the cookie's token and moves the session to its next one. Returns the session, or null if the token is no good.
 * Every token works once, so a copied cookie is noticed as soon as both copies have been used.
 */
export async function renewSession(token) {
  const parsed = readSignedToken('session', token);
  if (!parsed) return null;
  const { id, number } = parsed;
  const alive = { _id: id, expiresAt: { $gt: new Date() } };

  const renewed = await Session.findOneAndUpdate(
    { ...alive, renewals: number },
    { $set: { renewedAt: new Date(), expiresAt: sessionEnd() }, $inc: { renewals: 1 } },
    { returnDocument: 'after' },
  );
  if (renewed) return renewed;

  const session = await Session.findOne(alive);
  if (!session) return null;
  // Two tabs can renew at the same moment, and a page can be closed before its new cookie arrives.
  // So the previous token keeps working for a minute, and leads to the same new cookie.
  if (number === session.renewals - 1 && Date.now() - session.renewedAt < OVERLAP_MS) return session;

  // An older token: the cookie was copied. The server can't tell which copy is the real one, so both are signed out.
  console.warn(`[auth] An old session cookie was used again. Session ${id} has been ended.`);
  await endSessions({ _id: id });
  return null;
}

/** Ends the session this browser's cookie belongs to. */
export async function endCookieSession(req) {
  const parsed = readSignedToken('session', readSessionCookie(req));
  if (parsed) await endSessions({ _id: parsed.id });
}

/** Signs out every matching session, including its live connection. */
export async function endSessions(filter) {
  const sessions = await Session.find(filter).select('_id').lean();
  if (!sessions.length) return;
  await Session.deleteMany({ _id: { $in: sessions.map((s) => s._id) } });
  for (const { _id } of sessions) disconnectSession(_id);
}
