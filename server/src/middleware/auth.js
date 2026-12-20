import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { forbidden, unauthorized } from '../utils/httpError.js';

export const signToken = (user) =>
  jwt.sign({ sub: String(user._id), org: String(user.org), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

export async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw unauthorized();

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Your session has expired. Please log in again.');
  }
  const user = await User.findById(payload.sub).lean();
  if (!user) throw unauthorized();

  req.user = { id: user._id, org: user.org, role: user.role, name: user.name, email: user.email };
  next();
}

export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!roles.includes(req.user?.role)) throw forbidden();
    next();
  };
