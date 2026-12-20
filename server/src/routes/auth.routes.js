import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ACCESS_TOKEN_SECONDS, requireAuth, signAccessToken } from '../middleware/auth.js';
import { dashboardOnly } from '../middleware/origins.js';
import { apiLimiter, authLimiter } from '../middleware/rateLimits.js';
import { Invite } from '../models/Invite.js';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import {
  clearSessionCookie,
  endCookieSession,
  endSessions,
  readSessionCookie,
  renewSession,
  setSessionCookie,
  startSession,
} from '../services/sessions.js';
import { emitToOrg } from '../sockets/index.js';
import { conflict, HttpError, notFound, unauthorized } from '../utils/httpError.js';
import { readSignedToken } from '../utils/signedToken.js';
import { validateBody } from '../utils/validate.js';

const router = Router();
router.use(dashboardOnly);

export const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });
export const publicOrg = (o) => ({ id: String(o._id), name: o.name, plan: o.plan, createdAt: o.createdAt });

const personName = z.string().trim().min(2, 'Name is too short').max(80);
const newPassword = z.string().min(8, 'Password must be at least 8 characters').max(200);
const hashPassword = (password) => bcrypt.hash(password, 12);

const registerSchema = z.object({
  name: personName,
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(120),
  password: newPassword,
  orgName: z.string().trim().min(2, 'Company name is too short').max(100),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

const sessionResponse = (session, user, org) => ({
  token: signAccessToken(session),
  expiresIn: ACCESS_TOKEN_SECONDS,
  user: publicUser(user),
  org: publicOrg(org),
});

async function signIn(req, res, user, org, status = 200) {
  const session = await startSession(req, res, user);
  res.status(status).json(sessionResponse(session, user, org));
}

router.post('/register', authLimiter, validateBody(registerSchema), async (req, res) => {
  const { name, email, password, orgName } = req.body;
  if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists.');

  const org = await Organization.create({ name: orgName });
  let user;
  try {
    user = await User.create({ org: org._id, name, email, passwordHash: await hashPassword(password), role: 'owner', lastActiveAt: new Date() });
  } catch (err) {
    await Organization.deleteOne({ _id: org._id });
    throw err;
  }
  await signIn(req, res, user, org, 201);
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw unauthorized('Incorrect email or password.');
  user.lastActiveAt = new Date();
  await user.save();
  await signIn(req, res, user, await Organization.findById(user.org));
});

// The dashboard calls this when it opens, and whenever its access token is about to run out.
router.post('/refresh', apiLimiter, async (req, res) => {
  const cookie = readSessionCookie(req);
  if (!cookie) return res.status(204).end(); // not signed in, which isn't an error
  const session = await renewSession(cookie);
  const user = session && (await User.findByIdAndUpdate(session.user, { $set: { lastActiveAt: new Date() } }, { returnDocument: 'after' }));
  const org = user && (await Organization.findById(user.org));
  // The cookie stays as it is: another tab may have just signed in and got a new one, which must not be cleared.
  if (!org) throw unauthorized('Your session has expired. Please log in again.');
  setSessionCookie(req, res, session);
  res.json(sessionResponse(session, user, org));
});

router.post('/logout', apiLimiter, async (req, res) => {
  await endCookieSession(req);
  clearSessionCookie(req, res);
  res.status(204).end();
});

// Signs the user out on every device, including this one.
router.post('/logout-all', apiLimiter, requireAuth, async (req, res) => {
  await endSessions({ user: req.user.id });
  clearSessionCookie(req, res);
  res.status(204).end();
});

router.get('/me', requireAuth, async (req, res) => {
  const [user, org] = await Promise.all([User.findById(req.user.id), Organization.findById(req.user.org)]);
  if (!user || !org) throw unauthorized();
  res.json({ user: publicUser(user), org: publicOrg(org) });
});

// ---------- Joining a team with an invite link (created in team.routes.js) ----------

const INVITE_GONE = 'This invite link no longer works. Ask your teammate for a new one.';

async function findInvite(token) {
  const parsed = readSignedToken('invite', token);
  const invite =
    parsed && (await Invite.findOne({ _id: parsed.id, expiresAt: { $gt: new Date() } }).populate('org').populate('invitedBy', 'name').lean());
  if (!invite?.org) throw notFound(INVITE_GONE);
  if (await User.exists({ email: invite.email })) {
    throw conflict('This email address already has a Sahayak account. Ask your teammate to invite another address.');
  }
  return invite;
}

router.post('/invites/lookup', apiLimiter, validateBody(z.object({ token: z.string().max(200) })), async (req, res) => {
  const { org, email, role, invitedBy } = await findInvite(req.body.token);
  res.json({ orgName: org.name, email, role, invitedBy: invitedBy?.name || null });
});

router.post(
  '/invites/accept',
  authLimiter,
  validateBody(z.object({ token: z.string().max(200), name: personName, password: newPassword })),
  async (req, res) => {
    const { token, name, password } = req.body;
    const { _id, org, email, role } = await findInvite(token);
    const passwordHash = await hashPassword(password);
    // Taking the invite out of the database first means that a link works once, and never after it was cancelled.
    const { deletedCount } = await Invite.deleteOne({ _id });
    if (!deletedCount) throw notFound(INVITE_GONE);
    const user = await User.create({ org: org._id, name, email, passwordHash, role, lastActiveAt: new Date() });
    emitToOrg(org._id, 'team:updated', {});
    await signIn(req, res, user, org, 201);
  },
);

export default router;
