// Workspace AI configuration — everything the "AI Providers" settings page needs.
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireRole } from '../middleware/auth.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';
import { Organization } from '../models/Organization.js';
import {
  AIError,
  buildClient,
  describeAIError,
  embeddingSignature,
  getChatRuntime,
  getEmbeddingRuntime,
  getProviderCredentials,
  PROVIDER_IDS,
  PROVIDERS,
} from '../services/ai/index.js';
import { assertPublicHost } from '../services/rag/extract.js';
import { reindexSources } from '../services/rag/ingest.js';
import { encryptSecret, maskSecret } from '../utils/crypto.js';
import { badRequest, notFound } from '../utils/httpError.js';
import { validateBody } from '../utils/validate.js';
import { publicOrg } from './auth.routes.js';

const router = Router();
const canManage = requireRole('owner', 'admin');

async function aiSettingsResponse(orgId) {
  const org = await Organization.findById(orgId);
  const { aiSettings } = org.toObject();
  const signature = embeddingSignature(aiSettings.embedding);

  const providers = PROVIDER_IDS.map((id) => {
    const meta = PROVIDERS[id];
    const creds = getProviderCredentials(org, id);
    return {
      ...meta,
      configured: meta.needsKey ? Boolean(creds.apiKey) : Boolean(creds.baseUrl),
      keySource: creds.source, // 'workspace' | 'server' | null
      maskedKey: creds.source === 'workspace' ? maskSecret(creds.apiKey) : '',
      baseUrl: creds.baseUrl,
      keyError: creds.keyError,
    };
  });

  const staleSources = await KnowledgeSource.countDocuments({ org: org._id, status: 'ready', embeddingSignature: { $ne: signature } });
  const failedSources = await KnowledgeSource.countDocuments({ org: org._id, status: 'failed' });

  return {
    providers,
    chat: aiSettings.chat,
    embedding: aiSettings.embedding,
    embeddingSignature: signature,
    staleSources,
    failedSources,
    vectorSearch: env.vectorSearch,
  };
}

function getProviderMeta(providerId) {
  const meta = PROVIDERS[providerId];
  if (!meta) throw notFound(`Unknown provider "${providerId}".`);
  return meta;
}

router.get('/ai', async (req, res) => {
  res.json(await aiSettingsResponse(req.user.org));
});

// Save / replace a provider's API key (encrypted) and/or base URL, then verify it with a cheap call.
router.put(
  '/ai/providers/:providerId',
  canManage,
  validateBody(z.object({ apiKey: z.string().trim().max(500).optional(), baseUrl: z.string().trim().max(300).optional() })),
  async (req, res) => {
    const { providerId } = req.params;
    const meta = getProviderMeta(providerId);
    const org = await Organization.findById(req.user.org);
    const current = org.providers.get(providerId);
    const next = { apiKey: current?.apiKey || '', baseUrl: current?.baseUrl || '', updatedAt: new Date() };

    if (req.body.apiKey) next.apiKey = encryptSecret(req.body.apiKey);
    if (req.body.baseUrl !== undefined) {
      if (req.body.baseUrl && !/^https?:\/\//i.test(req.body.baseUrl)) throw badRequest('Base URL must start with http:// or https://');
      if (req.body.baseUrl && !env.allowPrivateAiUrls) await assertPublicHost(new URL(req.body.baseUrl).hostname);
      next.baseUrl = req.body.baseUrl.replace(/\/+$/, '');
    }
    if (meta.needsKey && !next.apiKey) throw badRequest('Enter an API key.');
    if (meta.needsBaseUrl && !next.baseUrl) throw badRequest('Enter a base URL.');

    org.providers.set(providerId, next);
    await org.save();

    let verification;
    try {
      const client = buildClient(org, providerId);
      if (meta.chat) {
        const models = await client.listModels();
        verification = { ok: true, message: `Connected — ${models.length} models available.` };
      } else {
        await client.embed({ model: meta.defaults.embeddingModel, texts: ['ping'] });
        verification = { ok: true, message: 'Connected.' };
      }
    } catch (err) {
      verification = { ok: false, message: err instanceof AIError ? describeAIError(err) : err.message };
    }

    res.json({ ...(await aiSettingsResponse(org._id)), verification });
  },
);

router.delete('/ai/providers/:providerId', canManage, async (req, res) => {
  getProviderMeta(req.params.providerId);
  const org = await Organization.findById(req.user.org);
  org.providers.delete(req.params.providerId);
  await org.save();
  res.json(await aiSettingsResponse(org._id));
});

router.get('/ai/providers/:providerId/models', async (req, res) => {
  getProviderMeta(req.params.providerId);
  const org = await Organization.findById(req.user.org);
  try {
    const models = await buildClient(org, req.params.providerId).listModels();
    res.json({ models });
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    res.status(400).json({ error: describeAIError(err) });
  }
});

const nullableNumber = (schema) => schema.nullable().optional();

const chatSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().trim().min(1, 'Choose a chat model').max(200),
  temperature: nullableNumber(z.number().min(0).max(2)),
  maxTokens: nullableNumber(z.number().int().min(1).max(64_000)),
});

const embeddingSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().trim().min(1, 'Choose an embedding model').max(200),
  dimensions: nullableNumber(z.number().int().min(64).max(8192)),
});

router.put('/ai', canManage, validateBody(z.object({ chat: chatSchema.optional(), embedding: embeddingSchema.optional() })), async (req, res) => {
  const { chat, embedding } = req.body;
  const org = await Organization.findById(req.user.org);
  if (chat) {
    if (!PROVIDERS[chat.provider].chat) throw badRequest(`${PROVIDERS[chat.provider].label} cannot be used for chat.`);
    org.aiSettings.chat = { provider: chat.provider, model: chat.model, temperature: chat.temperature ?? null, maxTokens: chat.maxTokens ?? null };
  }
  if (embedding) {
    if (!PROVIDERS[embedding.provider].embedding) throw badRequest(`${PROVIDERS[embedding.provider].label} cannot create embeddings.`);
    org.aiSettings.embedding = { provider: embedding.provider, model: embedding.model, dimensions: embedding.dimensions ?? null };
  }
  await org.save();
  res.json(await aiSettingsResponse(org._id));
});

// Try a model (saved or not yet saved) and report latency + a sample, without touching settings.
router.post(
  '/ai/test',
  validateBody(
    z.object({
      kind: z.enum(['chat', 'embedding']),
      provider: z.enum(PROVIDER_IDS),
      model: z.string().trim().min(1).max(200),
      temperature: nullableNumber(z.number().min(0).max(2)),
      maxTokens: nullableNumber(z.number().int().min(1).max(64_000)),
      dimensions: nullableNumber(z.number().int().min(64).max(8192)),
    }),
  ),
  async (req, res) => {
    const { kind, provider, model, temperature, maxTokens, dimensions } = req.body;
    const org = await Organization.findById(req.user.org);
    const startedAt = Date.now();
    try {
      if (kind === 'chat') {
        const runtime = getChatRuntime(org, { provider, model, temperature: temperature ?? null, maxTokens: maxTokens ?? null });
        const result = await runtime.chat({
          system: 'You are running a connection test. Reply with one short, friendly sentence.',
          messages: [{ role: 'user', content: 'Hi! Please confirm you are working.' }],
        });
        return res.json({ ok: true, latencyMs: Date.now() - startedAt, reply: result.text.slice(0, 400), usage: result.usage });
      }
      const runtime = getEmbeddingRuntime(org, { provider, model, dimensions: dimensions ?? null });
      const [vector] = await runtime.embed(['Hello world'], 'query');
      return res.json({ ok: true, latencyMs: Date.now() - startedAt, dimensions: vector?.length || 0 });
    } catch (err) {
      if (!(err instanceof AIError)) throw err;
      return res.json({ ok: false, latencyMs: Date.now() - startedAt, error: describeAIError(err) });
    }
  },
);

// Re-embed every source that was indexed with a different embedding model (or failed).
router.post('/ai/reindex', canManage, async (req, res) => {
  const org = await Organization.findById(req.user.org);
  const signature = embeddingSignature(org.toObject().aiSettings.embedding);
  const queued = await reindexSources({
    org: org._id,
    $or: [{ status: 'ready', embeddingSignature: { $ne: signature } }, { status: 'failed' }],
  });
  res.json({ queued });
});

router.patch('/org', canManage, validateBody(z.object({ name: z.string().trim().min(2).max(100) })), async (req, res) => {
  const org = await Organization.findByIdAndUpdate(req.user.org, { $set: { name: req.body.name } }, { returnDocument: 'after' });
  res.json({ org: publicOrg(org) });
});

export default router;
