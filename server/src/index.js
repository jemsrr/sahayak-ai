import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';
import { resumePendingIngestion } from './services/rag/ingest.js';
import { initSockets } from './sockets/index.js';

const app = createApp();
const server = http.createServer(app);
initSockets(server);

try {
  await connectDB();
} catch (err) {
  console.error(`✗ Could not connect to MongoDB at ${env.mongoUriForLogs}\n  ${err.message}`);
  process.exit(1);
}

server.listen(env.port, () => {
  console.log(`✓ API ready on ${env.publicServerUrl}  (vector search: ${env.vectorSearch})`);
  console.log(`  Widget script: ${env.publicServerUrl}/widget.js`);
});

resumePendingIngestion().catch((err) => console.error('[ingest] resume failed:', err));

async function shutdown(signal) {
  console.log(`\n${signal} received — shutting down…`);
  server.close();
  await mongoose.disconnect().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
