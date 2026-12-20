import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { forbidden, unauthorized } from '../utils/httpError.js';

export const ACCESS_TOKEN_SECONDS = 15 * 60;

/** The short-lived token the dashboard sends with every request. It belongs to one session (services/sessions.js). */
export const signAccessToken = (session) =>
  jwt.sign({ sub: String(session.user), sid: String(session._id) }, env.jwtSecret, { expiresIn: ACCESS_TOKEN_SECONDS });

/** The signed-in user behind an access token, or null. Looks in the database, so signing out and role changes work at once. */
export async function authenticate(accessToken) {
  let payload;
  try {
    payload = jwt.verify(String(accessToken || ''), env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (!payload.sid) return null; // made by an older version, which had no sessions
  const [user, session] = await Promise.all([User.findById(payload.sub).lean(), Session.exists({ _id: payload.sid, user: payload.sub })]);
  if (!user || !session) return null;
  return { id: user._id, sessionId: payload.sid, org: user.org, role: user.role, name: user.name, email: user.email };
}

export async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw unauthorized();
  req.user = await authenticate(header.slice(7));
  if (!req.user) throw unauthorized('Your session has expired. Please log in again.');
  next();
}

export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!roles.includes(req.user?.role)) throw forbidden();
    next();
  };
