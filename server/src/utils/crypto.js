import crypto from 'node:crypto';
import { env } from '../config/env.js';

// AES-256-GCM: authenticated encryption for API keys stored in MongoDB.
// Format: v1:<iv>:<authTag>:<ciphertext> (base64 parts)
const ALGORITHM = 'aes-256-gcm';
const key = () => Buffer.from(env.encryptionKey, 'hex');

export function encryptSecret(plainText) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

export function decryptSecret(payload) {
  if (!payload) return '';
  const [version, iv, tag, data] = payload.split(':');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised secret format');
  const decipher = crypto.createDecipheriv(ALGORITHM, key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

/** "AIzaSyD...xyz9" -> "AIza••••xyz9" — safe to send to the browser. */
export function maskSecret(secret) {
  if (!secret) return '';
  if (secret.length <= 10) return '••••••';
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
