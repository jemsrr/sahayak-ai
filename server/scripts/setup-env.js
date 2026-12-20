// Creates server/.env from .env.example with freshly generated secrets.
// Usage: npm run setup
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');

if (existsSync(envPath)) {
  console.log('server/.env already exists - leaving it unchanged.');
  process.exit(0);
}

const content = readFileSync(examplePath, 'utf8')
  .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(48).toString('hex')}`)
  .replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`);

writeFileSync(envPath, content);
console.log('Created server/.env with a new JWT_SECRET and ENCRYPTION_KEY.');
