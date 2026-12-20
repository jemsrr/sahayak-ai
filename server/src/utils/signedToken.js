// Tokens the server can check, and create again, without storing them: "<id>.<number>.<signature>".
// Used for the sign-in cookie (number = how many times it was renewed) and for invite links.
import crypto from 'node:crypto';
import { env } from '../config/env.js';

const key = Buffer.from(crypto.hkdfSync('sha256', env.jwtSecret, '', 'sahayak signed tokens', 32));
const sign = (kind, id, number) => crypto.createHmac('sha256', key).update(`${kind}:${id}:${number}`).digest('base64url');

/** @param {'session' | 'invite'} kind a token made for one purpose is never valid for another */
export const createSignedToken = (kind, id, number = 0) => `${id}.${number}.${sign(kind, id, number)}`;

/** Returns { id, number }, or null if this server didn't create the token for this purpose. */
export function readSignedToken(kind, token) {
  const [, id, number, signature] = /^([0-9a-f]{24})\.(\d{1,9})\.([\w-]{43})$/.exec(String(token || '')) || [];
  if (!signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(sign(kind, id, number)))) return null;
  return { id, number: Number(number) };
}
