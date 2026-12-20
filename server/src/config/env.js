import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { parseEncryptionKey, parseProxyHops, redactUri } from '../utils/config.js';

// Always load server/.env, no matter which directory the process was started from.
dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env'), quiet: true });

function read(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function required(name) {
  const value = read(name);
  if (!value || value === 'change-me') {
    throw new Error(`Missing env var ${name}. Run "npm run setup" (creates server/.env) or set it manually.`);
  }
  return value;
}

const port = Number(read('PORT', 5000));
const encryptionKey = parseEncryptionKey(required('ENCRYPTION_KEY'));
const mongoUri = read('MONGODB_URI', 'mongodb://127.0.0.1:27017/sahayak');

export const env = Object.freeze({
  nodeEnv: read('NODE_ENV', 'development'),
  isProd: read('NODE_ENV') === 'production',
  port,
  // Render sets RENDER_EXTERNAL_URL to the service's public address.
  publicServerUrl: read('PUBLIC_SERVER_URL', read('RENDER_EXTERNAL_URL', `http://localhost:${port}`)).replace(/\/+$/, ''),
  clientUrls: read('CLIENT_URL', 'http://localhost:5173')
    .split(',')
    .map((url) => url.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  proxyHops: parseProxyHops(read('TRUST_PROXY_HOPS', read('NODE_ENV') === 'production' ? '1' : '0')),
  serveClient: read('SERVE_CLIENT', 'false') === 'true',
  mongoUri,
  mongoUriForLogs: redactUri(mongoUri),
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: read('JWT_EXPIRES_IN', '7d'),
  encryptionKey,
  // Allow AI base URLs and AI actions on private networks (e.g. a local Ollama). Off by default in production to prevent SSRF.
  allowPrivateUrls: read('ALLOW_PRIVATE_AI_URLS', read('NODE_ENV') === 'production' ? 'false' : 'true') === 'true',
  vectorSearch: read('VECTOR_SEARCH', 'local'),
  atlasVectorIndex: read('ATLAS_VECTOR_INDEX', 'chunk_vector_index'),
  atlasVectorDimensions: Number(read('ATLAS_VECTOR_DIMENSIONS', 768)),
  fallbackKeys: Object.freeze({
    gemini: read('GEMINI_API_KEY', ''),
    openai: read('OPENAI_API_KEY', ''),
    anthropic: read('ANTHROPIC_API_KEY', ''),
    voyage: read('VOYAGE_API_KEY', ''),
  }),
});
