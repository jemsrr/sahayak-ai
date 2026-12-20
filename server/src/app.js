import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiCors } from './middleware/origins.js';
import { apiLimiter } from './middleware/rateLimits.js';
import actionRoutes from './routes/actions.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import authRoutes from './routes/auth.routes.js';
import botRoutes from './routes/bots.routes.js';
import conversationRoutes from './routes/conversations.routes.js';
import demoStoreRoutes from './routes/demoStore.routes.js';
import insightsRoutes from './routes/insights.routes.js';
import knowledgeRoutes from './routes/knowledge.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import teamRoutes from './routes/team.routes.js';
import widgetRoutes from './routes/widget.routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '../public');
const clientDist = path.resolve(here, '../../client/dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.proxyHops); // so rate limits see the visitor's address, not the proxy's

  app.use(
    helmet({
      contentSecurityPolicy: false, // JSON API + a widget script embedded on other sites
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // widget.js is loaded cross-origin
      crossOriginEmbedderPolicy: false,
      frameguard: false, // the dashboard previews demo.html in an iframe
    }),
  );
  app.use(apiCors);
  app.use(express.json({ limit: '1mb' }));
  if (!env.isProd) app.use(morgan('dev'));

  app.use(express.static(publicDir, { maxAge: env.isProd ? '1h' : 0 }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, uptime: Math.round(process.uptime()) }));
  app.get('/api/meta', (_req, res) => res.json({ publicServerUrl: env.publicServerUrl, vectorSearch: env.vectorSearch }));

  app.use('/api/auth', authRoutes);
  app.use('/api/widget', widgetRoutes);
  app.use('/api/demo-store', apiLimiter, demoStoreRoutes);
  app.use('/api', apiLimiter, requireAuth);
  app.use('/api/team', teamRoutes);
  app.use('/api/conversations', conversationRoutes);
  app.use('/api/analytics', analyticsRoutes);
  // Agents answer chats. Bots, their knowledge and the AI settings are for owners and admins.
  app.use(['/api/settings', '/api/bots'], requireRole('owner', 'admin'));
  app.use('/api/settings', settingsRoutes);
  app.use('/api/bots/:botId/knowledge', knowledgeRoutes);
  app.use('/api/bots/:botId/insights', insightsRoutes);
  app.use('/api/bots/:botId/actions', actionRoutes);
  app.use('/api/bots', botRoutes);
  app.use('/api', notFoundHandler);

  // Optional single-service deploy: serve the built dashboard from this server.
  if (env.serveClient && existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
