import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, signToken } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimits.js';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import { HttpError, unauthorized } from '../utils/httpError.js';
import { validateBody } from '../utils/validate.js';

const router = Router();

export const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });
export const publicOrg = (o) => ({ id: String(o._id), name: o.name, plan: o.plan, createdAt: o.createdAt });

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  orgName: z.string().trim().min(2, 'Company name is too short').max(100),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

router.post('/register', authLimiter, validateBody(registerSchema), async (req, res) => {
  const { name, email, password, orgName } = req.body;
  if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists.');

  const org = await Organization.create({ name: orgName });
  try {
    const user = await User.create({ org: org._id, name, email, passwordHash: await bcrypt.hash(password, 12), role: 'owner' });
    res.status(201).json({ token: signToken(user), user: publicUser(user), org: publicOrg(org) });
  } catch (err) {
    await Organization.deleteOne({ _id: org._id });
    throw err;
  }
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw unauthorized('Incorrect email or password.');
  user.lastLoginAt = new Date();
  await user.save();
  const org = await Organization.findById(user.org);
  res.json({ token: signToken(user), user: publicUser(user), org: publicOrg(org) });
});

router.get('/me', requireAuth, async (req, res) => {
  const [user, org] = await Promise.all([User.findById(req.user.id), Organization.findById(req.user.org)]);
  if (!user || !org) throw unauthorized();
  res.json({ user: publicUser(user), org: publicOrg(org) });
});

export default router;
