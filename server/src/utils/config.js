// Pure helpers for reading configuration values (no environment access here).

/** Accepts 32 bytes as 64 hex characters, or as base64 (what hosts such as Render generate). Returns hex. */
export function parseEncryptionKey(value) {
  if (/^[0-9a-fA-F]{64}$/.test(value)) return value;
  if (/^[A-Za-z0-9+/]{43}=$/.test(value)) return Buffer.from(value, 'base64').toString('hex');
  throw new Error('ENCRYPTION_KEY must be 32 bytes: 64 hex characters, or 44 base64 characters.');
}

/** Number of proxies between the visitor and this server. Too low: all visitors share one rate limit. Too high: visitors can fake their address. */
export function parseProxyHops(value) {
  const hops = Number(value);
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 10.');
  return hops;
}

/** Hides the username and password in a connection string, so it is safe to log. */
export const redactUri = (uri) => uri.replace(/\/\/.*@/, '//***@');
